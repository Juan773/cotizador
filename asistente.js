// Asistente para cotizar rápido: lectura de documentos con IA, catálogo a partir del
// historial, numeración automática, márgenes y alertas para compras del Estado.
(function () {
  const UIT = 5500; // UIT 2026 (D.S. 301-2025-EF). Actualizar cada año.
  const TOPE_CONTRATO_MENOR = 8 * UIT;
  const MAX_IMAGENES = 4 * 1024 * 1024; // caracteres base64: Vercel admite 4.5 MB por petición
  const MAX_TEXTO = 400000;

  let app, $, state;
  let historial = [];
  let catalogo = [];          // último uso de cada producto
  let numeroSugerido = "";

  // ── Texto ────────────────────────────────────────────────
  const normalizar = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9.,/ ]+/g, " ").replace(/\s+/g, " ").trim();
  const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "con", "sin", "para", "por", "en", "un", "una", "und", "x", "y", "o", "a"]);
  const palabras = (t) => new Set(normalizar(t).split(/[ ,/]+/).filter(p => p && !VACIAS.has(p)));

  // Parecido entre 0 y 1. Si ambos tienen medidas y ninguna coincide, no son el mismo producto.
  function parecido(a, b) {
    const pa = palabras(a), pb = palabras(b);
    if (!pa.size || !pb.size) return 0;
    const numeros = (s) => [...s].filter(p => /\d/.test(p));
    const na = numeros(pa), nb = numeros(pb);
    if (na.length && nb.length && !na.some(n => pb.has(n))) return 0;
    const comunes = [...pa].filter(p => pb.has(p)).length;
    return (2 * comunes) / (pa.size + pb.size);
  }

  // ── Catálogo desde el historial ──────────────────────────
  function modoIgvDe(data) {
    if (data.igvMode) return data.igvMode;
    return data.totals?.tax ? "add" : "none";
  }

  function usarHistorial(cotizaciones) {
    historial = Array.isArray(cotizaciones) ? cotizaciones : [];
    const vistos = new Map();
    // Viene del más reciente al más antiguo: se conserva el último precio de cada producto
    historial.forEach(q => (q.data?.items || []).forEach(it => {
      const clave = normalizar(it.desc);
      if (!clave || !(it.priceIncIGV > 0) || vistos.has(clave)) return;
      vistos.set(clave, {
        ...it, clave,
        fecha: q.data.date || String(q.created_at).slice(0, 10),
        cliente: q.client_name || "",
        moneda: q.data.conditions?.currency || "S/",
        igv: modoIgvDe(q.data)
      });
    }));
    catalogo = [...vistos.values()];
    $("catalogoProductos").innerHTML = catalogo.map(p => `<option value="${app.escapeHtml(p.desc)}"></option>`).join("");
    pintarPistas();
    alertas();
  }

  function buscarEnCatalogo(desc, minimo = 0.6) {
    const clave = normalizar(desc);
    if (clave.length < 4) return null;
    const exacto = catalogo.find(p => p.clave === clave);
    if (exacto) return { producto: exacto, valor: 1 };
    let mejor = null;
    for (const producto of catalogo) {
      const valor = parecido(clave, producto.clave);
      if (valor >= minimo && valor > (mejor?.valor || 0)) mejor = { producto, valor };
    }
    return mejor;
  }

  // Precio anterior llevado al modo de IGV actual (con o sin IGV dentro del precio)
  function precioActual(p) {
    const tasa = 1 + app.toNumber($("taxRate").value) / 100;
    const modo = app.getIgvMode();
    if (p.igv === "included" && modo === "add") return app.redondear(p.priceIncIGV / tasa);
    if (p.igv === "add" && modo === "included") return app.redondear(p.priceIncIGV * tasa);
    return p.priceIncIGV;
  }

  const fechaCorta = (iso) => String(iso || "").split("-").reverse().join("/");
  const igvTexto = { add: "+ IGV", included: "IGV incluido", none: "sin IGV" };

  function pintarPistas() {
    document.querySelectorAll("#itemsBody [data-hint]").forEach(el => {
      const i = Number(el.dataset.hint);
      const it = state.items[i];
      const r = it && buscarEnCatalogo(it.desc);
      el.innerHTML = "";
      if (!r) return;
      const p = r.producto;
      const texto = document.createElement("span");
      texto.textContent = `${r.valor === 1 ? "Último precio" : `Parecido: ${p.desc.slice(0, 60)}`} · ${p.moneda} ${app.fmtNum(p.priceIncIGV)} ${igvTexto[p.igv]} · ${fechaCorta(p.fecha)} · ${p.cliente}`;
      el.appendChild(texto);
      if (p.moneda === app.getCurrency() && precioActual(p) !== it.priceIncIGV) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = "Usar";
        btn.addEventListener("click", () => usarProducto(i, p));
        el.appendChild(btn);
      }
    });
  }

  function usarProducto(i, p) {
    const it = state.items[i];
    it.priceIncIGV = precioActual(p);
    if (it.cost > 0) it.margin = app.redondear((it.priceIncIGV / it.cost - 1) * 100);
    if (p.clave === normalizar(it.desc)) {
      ["unit", "brand", "model", "origin", "specs", "image"].forEach(k => {
        if (p[k] && (!it[k] || (k === "unit" && it.unit === "UND"))) it[k] = p[k];
      });
    }
    app.renderItems();
    app.syncPreview();
    pintarPistas();
    alertas();
  }

  // ── Numeración ───────────────────────────────────────────
  // Sigue el formato de la última cotización de la empresa: 1002-2026 -> 1003-2026
  function siguienteNumero(empresa) {
    const propias = historial.filter(q => app.idEmpresa(q.company_id) === empresa);
    const usados = new Set(propias.map(q => String(q.quote_no).trim()));
    const partes = String(propias[0]?.quote_no || "").trim().match(/^(\D*)(\d+)(.*)$/);
    const anio = String(new Date().getFullYear());
    if (!partes) return `0001-${anio}`;
    const [, antes, numero, resto] = partes;
    const despues = resto.replace(/-(20\d{2}|\d{2})$/, (_, a) => `-${a.length === 4 ? anio : anio.slice(2)}`);
    let n = Number(numero), candidato;
    do {
      n += 1;
      candidato = antes + String(n).padStart(numero.length, "0") + despues;
    } while (usados.has(candidato));
    return candidato;
  }

  function sugerirNumero() {
    const campo = $("quoteNo");
    // No se toca un número escrito por el usuario ni el de una cotización abierta
    if (state.quoteId || !state.selectedCompany || (campo.value && campo.value !== numeroSugerido)) return;
    numeroSugerido = siguienteNumero(state.selectedCompany.id);
    campo.value = numeroSugerido;
    app.syncPreview();
  }

  // ── Alertas ──────────────────────────────────────────────
  function alertas() {
    const lista = [];
    const total = app.computeTotals().total;
    if (app.getCurrency() === "S/" && total > TOPE_CONTRATO_MENOR) {
      lista.push(`El total supera 8 UIT (S/ ${app.fmtNum(TOPE_CONTRATO_MENOR)}): ya no entra como contrato menor.`);
    }
    const limite = $("reqDeadline").value;
    if (limite) {
      const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
      const dias = Math.round((new Date(`${limite}T00:00:00`) - hoy) / 86400000);
      if (dias < 0) lista.push(`La fecha límite para cotizar ya pasó (${fechaCorta(limite)}).`);
      else if (dias <= 2) lista.push(dias === 0 ? "Hoy vence el plazo para cotizar." : `Quedan ${dias} día(s) para cotizar.`);
    }
    const req = normalizar($("reqNo").value), ruc = $("clientDoc").value.trim();
    if (req && ruc) {
      const otra = historial.find(q => q.data?.form && normalizar(q.data.form.reqNo) === req && q.data.form.clientDoc === ruc
        && app.idEmpresa(q.company_id) !== state.selectedCompany?.id);
      if (otra) lista.push("Este requerimiento ya se cotizó con otra de tus empresas. Si están vinculadas, presentar ambas puede sancionarse.");
    }
    const perdida = state.items.filter(it => it.cost > 0 && it.priceIncIGV < it.cost).length;
    if (perdida) lista.push(`${perdida} ítem(s) tienen un precio menor al costo.`);

    $("alertas").innerHTML = lista.map(t => `<div class="alerta">${app.escapeHtml(t)}</div>`).join("");
  }

  // ── Documentos que pide la entidad ───────────────────────
  function pintarDocs() {
    const cont = $("docsPedidos");
    cont.innerHTML = "";
    if (!state.docs.length) return;
    const titulo = document.createElement("div");
    titulo.className = "docs-pedidos__titulo";
    titulo.textContent = "Documentos que piden (no sale en el PDF)";
    cont.appendChild(titulo);
    state.docs.forEach(d => {
      const fila = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.checked = !!d.listo;
      check.addEventListener("change", () => { d.listo = check.checked; });
      fila.append(check, document.createTextNode(d.nombre));
      cont.appendChild(fila);
    });
  }

  // ── Lectura con IA ───────────────────────────────────────
  let tipo = "requerimiento";

  const abrirIa = (t) => {
    tipo = t;
    $("iaTitulo").textContent = t === "requerimiento" ? "Leer requerimiento de la entidad" : "Leer cotización de proveedor";
    pantallaSubir();
    $("iaModal").classList.add("is-active");
  };
  const cerrarIa = () => $("iaModal").classList.remove("is-active");

  function pantallaSubir(error, textoPrevio = "") {
    $("iaCuerpo").innerHTML = `
      ${error ? `<div class="alerta">${app.escapeHtml(error)}</div>` : ""}
      <label class="ia-zona" id="iaZona">
        <input type="file" id="iaArchivo" accept=".pdf,.docx,.xlsx,.xls,image/*" hidden />
        <strong>Elige un archivo o arrástralo aquí</strong>
        <span>PDF, Word (.docx), Excel o foto. También PDF escaneado.</span>
      </label>
      <div class="field">
        <label>O pega el texto (por ejemplo, de un correo)</label>
        <textarea id="iaTexto" rows="5"></textarea>
      </div>
      <div class="ia-acciones">
        <button class="btn btn--primary" id="iaLeerTexto" type="button">Leer texto</button>
      </div>
      <p class="ia-nota">Usa una IA gratuita: el proveedor puede usar lo que envíes para mejorar sus modelos.</p>`;
    $("iaTexto").value = textoPrevio;
    $("iaArchivo").addEventListener("change", (e) => e.target.files[0] && leerArchivo(e.target.files[0]));
    const zona = $("iaZona");
    ["dragover", "dragleave", "drop"].forEach(ev => zona.addEventListener(ev, (e) => {
      e.preventDefault();
      zona.classList.toggle("is-encima", ev === "dragover");
      if (ev === "drop" && e.dataTransfer.files[0]) leerArchivo(e.dataTransfer.files[0]);
    }));
    $("iaLeerTexto").addEventListener("click", () => {
      const texto = $("iaTexto").value.trim();
      if (texto) consultar({ texto });
    });
  }

  // Librerías que solo se descargan cuando hacen falta
  const scripts = {};
  const cargarScript = (url) => scripts[url] ||= new Promise((ok, falla) => {
    const el = document.createElement("script");
    el.src = url;
    el.onload = ok;
    el.onerror = () => { delete scripts[url]; falla(new Error("No se pudo cargar el lector de documentos. Revisa tu conexión.")); };
    document.head.appendChild(el);
  });

  // Las fotos del celular se reducen para que entren en la petición
  function aJpeg(fuente, ancho, alto, lado = 1700) {
    const escala = Math.min(1, lado / Math.max(ancho, alto));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(ancho * escala);
    canvas.height = Math.round(alto * escala);
    canvas.getContext("2d").drawImage(fuente, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
  }

  // Une los fragmentos de una página en filas, para que las tablas conserven sus columnas
  function textoDePagina(items) {
    const filas = [];
    items.filter(t => t.str.trim()).forEach(t => {
      const [x, y] = [t.transform[4], t.transform[5]];
      let fila = filas.find(f => Math.abs(f.y - y) < 3);
      if (!fila) filas.push(fila = { y, celdas: [] });
      fila.celdas.push({ x, fin: x + t.width, str: t.str });
    });
    return filas.sort((a, b) => b.y - a.y).map(f => {
      f.celdas.sort((a, b) => a.x - b.x);
      return f.celdas.reduce((linea, c, i) => {
        const hueco = i ? c.x - f.celdas[i - 1].fin : 0;
        return linea + (hueco > 8 ? " | " : hueco > 1 ? " " : "") + c.str;
      }, "");
    }).join("\n");
  }

  // Lee el texto del PDF; las páginas escaneadas se envían como imagen
  async function leerPdf(archivo) {
    const base = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
    await cargarScript(`${base}pdf.min.js`);
    pdfjsLib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.js`;
    const pdf = await pdfjsLib.getDocument({ data: await archivo.arrayBuffer() }).promise;
    const paginas = [], imagenes = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const pagina = await pdf.getPage(n);
      const contenido = textoDePagina((await pagina.getTextContent()).items);
      if (contenido.length > 60) {
        paginas.push(`--- Página ${n} ---\n${contenido}`);
        continue;
      }
      if (imagenes.length >= 8) throw new Error("El PDF escaneado tiene más de 8 páginas. Sube solo las páginas con los ítems.");
      const vista = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({ scale: 1500 / Math.max(vista.width, vista.height) });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await pagina.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      imagenes.push(aJpeg(canvas, canvas.width, canvas.height));
    }
    return { texto: paginas.join("\n\n"), imagenes };
  }

  async function convertir(archivo) {
    const ext = archivo.name.split(".").pop().toLowerCase();
    if (ext === "pdf") return leerPdf(archivo);
    if (ext === "docx") {
      await cargarScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js");
      // En HTML se conservan las filas y columnas de las tablas
      const { value } = await mammoth.convertToHtml({ arrayBuffer: await archivo.arrayBuffer() }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
      return { texto: value.replace(/<\/(td|th)>/g, " | ").replace(/<\/(p|tr|li|h\d)>/g, "\n").replace(/<[^>]+>/g, "")
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"') };
    }
    if (ext === "xlsx" || ext === "xls") {
      if (typeof XLSX === "undefined") throw new Error("No cargó el lector de Excel. Revisa tu conexión.");
      const libro = XLSX.read(new Uint8Array(await archivo.arrayBuffer()), { type: "array" });
      return { texto: libro.SheetNames.map(h => `HOJA ${h}\n${XLSX.utils.sheet_to_csv(libro.Sheets[h], { blankrows: false })}`).join("\n\n") };
    }
    if (archivo.type.startsWith("image/")) {
      const img = await createImageBitmap(archivo);
      return { imagenes: [aJpeg(img, img.width, img.height)] };
    }
    throw new Error(ext === "doc" ? "Guarda el Word como .docx o PDF y vuelve a subirlo." : "Formato no admitido. Usa PDF, Word, Excel o una foto.");
  }

  async function leerArchivo(archivo) {
    pantallaCargando();
    try {
      const documento = await convertir(archivo);
      if ((documento.imagenes || []).join("").length > MAX_IMAGENES) throw new Error("Las páginas escaneadas pesan demasiado. Sube solo las que tienen los ítems.");
      if ((documento.texto || "").length > MAX_TEXTO) throw new Error("El documento es demasiado largo. Sube solo las páginas con los ítems.");
      await consultar(documento);
    } catch (e) {
      pantallaSubir(e.name === "PasswordException" ? "El PDF tiene contraseña. Guárdalo sin contraseña y vuelve a subirlo." : e.message);
    }
  }

  function pantallaCargando() {
    $("iaCuerpo").innerHTML = `<div class="ia-cargando"><div class="ia-giro"></div>Leyendo el documento… suele tardar menos de un minuto.</div>`;
  }

  async function consultar(documento) {
    pantallaCargando();
    try {
      const r = await fetch("/api/extraer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo, ...documento })
      });
      const cuerpo = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(cuerpo.error || `No se pudo leer el documento (HTTP ${r.status}).`);
      const datos = cuerpo.datos || {};
      datos.items = (Array.isArray(datos.items) ? datos.items : []).filter(i => i && i.descripcion);
      if (!datos.items.length) throw new Error("No encontré ítems en el documento. Revisa que sea el correcto.");
      if (tipo === "requerimiento") revisarRequerimiento(datos); else revisarProveedor(datos);
    } catch (e) {
      pantallaSubir(e.message, documento.texto && documento.texto.length < 20000 ? documento.texto : "");
    }
  }

  const texto = (v) => (v == null ? "" : String(v).trim());
  const hayItems = () => state.items.some(it => texto(it.desc));

  function campoRevision(etiqueta, id, valor, clase = "") {
    return `<div class="field ${clase}"><label>${etiqueta}</label><input id="${id}" value="${app.escapeHtml(texto(valor))}" /></div>`;
  }

  function revisarRequerimiento(d) {
    const e = d.entidad || {};
    const docs = (d.documentos || []).map(texto).filter(Boolean);
    const avisos = (d.avisos || []).map(texto).filter(Boolean);
    const sugeridos = d.items.map(it => buscarEnCatalogo(`${texto(it.descripcion)} ${texto(it.marca)} ${texto(it.modelo)}`)
      || buscarEnCatalogo(it.descripcion));

    $("iaCuerpo").innerHTML = `
      <p class="ia-nota">Compara con el documento y corrige lo que haga falta.</p>
      ${avisos.map(a => `<div class="alerta">${app.escapeHtml(a)}</div>`).join("")}
      <div class="grid">
        ${campoRevision("Entidad", "ia_nombre", e.nombre, "span-2")}
        ${campoRevision("RUC", "ia_ruc", e.ruc)}
        ${campoRevision("Atención", "ia_contacto", e.contacto)}
        ${campoRevision("Dirección", "ia_direccion", e.direccion, "span-2")}
        ${campoRevision("N° de requerimiento", "ia_numero", d.numero)}
        <div class="field"><label>Fecha límite</label><input id="ia_limite" type="date" value="${/^\d{4}-\d{2}-\d{2}$/.test(d.fecha_limite) ? d.fecha_limite : ""}" /></div>
        ${campoRevision("Objeto", "ia_objeto", d.objeto, "span-2")}
        ${campoRevision("Plazo de entrega", "ia_plazo", d.plazo_entrega)}
        ${campoRevision("Forma de pago", "ia_pago", d.forma_pago)}
        ${campoRevision("Lugar de entrega", "ia_lugar", d.lugar_entrega, "span-2")}
        ${campoRevision("Garantía", "ia_garantia", d.garantia)}
        ${campoRevision("Vigencia de la oferta", "ia_vigencia", d.vigencia_oferta)}
      </div>
      <h3>${d.items.length} ítem(s)</h3>
      <div class="ia-tabla"><table>
        <thead><tr><th></th><th>Descripción</th><th>Cant.</th><th>Und.</th><th>Precio de tu historial</th></tr></thead>
        <tbody>${d.items.map((it, i) => {
          const s = sugeridos[i]?.producto;
          const sirve = s && s.moneda === app.getCurrency();
          return `<tr data-fila="${i}">
            <td><input type="checkbox" data-c="usar" checked aria-label="Incluir" /></td>
            <td><input data-c="desc" value="${app.escapeHtml(texto(it.descripcion))}" />
              ${texto(it.especificaciones) ? `<div class="ia-esp">${app.escapeHtml(texto(it.especificaciones))}</div>` : ""}</td>
            <td><input data-c="cant" type="number" step="0.01" value="${app.toNumber(it.cantidad ?? 1)}" /></td>
            <td><input data-c="unit" value="${app.escapeHtml(texto(it.unidad) || "UND")}" /></td>
            <td>${sirve ? `<label class="ia-precio"><input type="checkbox" data-c="precio" ${sugeridos[i].valor >= 0.8 ? "checked" : ""} /> ${s.moneda} ${app.fmtNum(precioActual(s))}</label><div class="ia-esp">${app.escapeHtml(s.desc.slice(0, 70))} · ${fechaCorta(s.fecha)}</div>` : `<span class="ia-esp">Sin precio previo</span>`}</td>
          </tr>`;
        }).join("")}</tbody></table></div>
      ${docs.length ? `<h3>Documentos que piden</h3><ul class="ia-docs">${docs.map(x => `<li>${app.escapeHtml(x)}</li>`).join("")}</ul>` : ""}
      ${hayItems() ? `<label class="ia-opcion"><input type="checkbox" id="iaReemplazar" checked /> Reemplazar los ítems que ya están en la cotización</label>` : ""}
      <label class="ia-opcion"><input type="checkbox" id="iaEspecs" checked /> Incluir las especificaciones en el PDF</label>
      <div class="ia-acciones">
        <button class="btn btn--ghost" id="iaVolver" type="button">Volver</button>
        <button class="btn btn--primary" id="iaAplicar" type="button">Aplicar a la cotización</button>
      </div>`;

    $("iaVolver").addEventListener("click", () => pantallaSubir());
    $("iaAplicar").addEventListener("click", () => {
      const v = (id) => $(id).value.trim();
      const poner = (id, valor) => { if (valor) $(id).value = valor; };
      poner("clientName", v("ia_nombre"));
      poner("clientDoc", v("ia_ruc"));
      poner("clientAttn", v("ia_contacto"));
      poner("clientAddress", v("ia_direccion"));
      poner("reqNo", v("ia_numero"));
      poner("reqDeadline", v("ia_limite"));
      poner("reqObject", v("ia_objeto"));
      poner("delivery", v("ia_plazo"));
      poner("deliveryPlace", v("ia_lugar"));
      poner("paymentTerms", v("ia_pago"));
      poner("warranty", v("ia_garantia"));
      poner("validity", v("ia_vigencia"));
      state.docs = docs.map(nombre => ({ nombre, listo: false }));

      const conSpecs = $("iaEspecs").checked;
      const nuevos = filasElegidas().map(({ i, fila }) => {
        const it = d.items[i];
        const s = sugeridos[i]?.producto;
        return {
          ...itemVacio(),
          desc: fila("desc").value.trim(),
          cant: app.toNumber(fila("cant").value),
          unit: fila("unit").value.trim() || "UND",
          brand: texto(it.marca), model: texto(it.modelo), origin: texto(it.procedencia),
          specs: conSpecs ? texto(it.especificaciones) : "",
          priceIncIGV: fila("precio")?.checked ? precioActual(s) : 0
        };
      });
      const reemplazar = !hayItems() || $("iaReemplazar")?.checked;
      state.items = reemplazar ? nuevos : [...state.items, ...nuevos];
      terminar(`${nuevos.length} ítem(s) cargados. Falta revisar los precios.`);
      // Completa la dirección, el departamento y el distrito con los datos de SUNAT
      if (/^\d{11}$/.test($("clientDoc").value)) app.fetchRUCData($("clientDoc").value);
    });
  }

  function revisarProveedor(d) {
    const tasa = 1 + app.toNumber($("taxRate").value) / 100;
    const modo = app.getIgvMode();
    const incluye = d.incluye_igv === true || d.incluye_igv === "true";
    const excluye = d.incluye_igv === false || d.incluye_igv === "false";
    const moneda = /\$|usd|d[oó]lar/i.test(texto(d.moneda)) ? "$" : "S/";
    // El costo debe estar en la misma base que tu precio
    const ajuste = incluye && modo === "add" ? 1 / tasa : excluye && modo === "included" ? tasa : 1;
    const nota = ajuste < 1 ? "Quitar el IGV a los costos, porque tus precios van sin IGV"
      : ajuste > 1 ? "Sumar el IGV a los costos, porque tus precios lo incluyen" : "";

    const actuales = state.items.map((it, i) => ({ i, desc: texto(it.desc) })).filter(x => x.desc);
    const usados = new Set();
    const destino = d.items.map(it => {
      let mejor = { valor: 0.45, i: "" };
      actuales.forEach(a => {
        if (usados.has(a.i)) return;
        const valor = parecido(it.descripcion, a.desc);
        if (valor > mejor.valor) mejor = { valor, i: a.i };
      });
      if (mejor.i !== "") usados.add(mejor.i);
      return mejor.i;
    });

    $("iaCuerpo").innerHTML = `
      <p class="ia-nota"><strong>${app.escapeHtml(texto(d.proveedor) || "Proveedor")}</strong>
        ${[texto(d.numero), moneda, incluye ? "precios con IGV" : excluye ? "precios sin IGV" : "no indica si incluye IGV", texto(d.validez) && `vigencia: ${texto(d.validez)}`].filter(Boolean).map(app.escapeHtml).join(" · ")}</p>
      ${moneda !== app.getCurrency() ? `<div class="alerta">La cotización del proveedor está en ${moneda} y la tuya en ${app.escapeHtml(app.getCurrency())}. Indica el tipo de cambio.</div>` : ""}
      <div class="grid">
        <div class="field"><label>Margen %</label><input id="iaMargen" type="number" step="0.01" value="${localStorage.getItem("margenHabitual") || ""}" placeholder="Ej. 25" /></div>
        ${moneda !== app.getCurrency() ? `<div class="field"><label>Multiplicar costos por</label><input id="iaCambio" type="number" step="0.0001" placeholder="Tipo de cambio" /></div>` : ""}
      </div>
      ${!incluye && !excluye ? `<div class="alerta">No se puede saber si los precios del proveedor incluyen IGV. Revísalo antes de aplicar.</div>` : ""}
      ${nota ? `<label class="ia-opcion"><input type="checkbox" id="iaAjuste" checked /> ${nota}</label>` : ""}
      <div class="ia-tabla"><table>
        <thead><tr><th></th><th>Producto del proveedor</th><th>Costo unit.</th><th>Va en</th></tr></thead>
        <tbody>${d.items.map((it, i) => `<tr data-fila="${i}">
          <td><input type="checkbox" data-c="usar" checked aria-label="Incluir" /></td>
          <td><input data-c="desc" value="${app.escapeHtml(texto(it.descripcion))}" /></td>
          <td><input data-c="cost" type="number" step="0.01" value="${app.toNumber(it.precio_unitario ?? 0)}" /></td>
          <td><select data-c="destino"><option value="">Ítem nuevo</option>${actuales.map(a =>
            `<option value="${a.i}" ${destino[i] === a.i ? "selected" : ""}>#${a.i + 1} ${app.escapeHtml(a.desc.slice(0, 45))}</option>`).join("")}</select></td>
        </tr>`).join("")}</tbody></table></div>
      <div class="ia-acciones">
        <button class="btn btn--ghost" id="iaVolver" type="button">Volver</button>
        <button class="btn btn--primary" id="iaAplicar" type="button">Aplicar costos y margen</button>
      </div>`;

    $("iaVolver").addEventListener("click", () => pantallaSubir());
    $("iaAplicar").addEventListener("click", () => {
      let cambio = 1;
      if ($("iaCambio")) {
        cambio = app.toNumber($("iaCambio").value);
        if (!(cambio > 0)) { app.avisar("Escribe el tipo de cambio", "error"); $("iaCambio").focus(); return; }
      }
      const margen = app.toNumber($("iaMargen").value);
      if (margen) localStorage.setItem("margenHabitual", margen);
      const factor = cambio * ($("iaAjuste")?.checked ? ajuste : 1);

      if (!hayItems()) state.items = [];
      const filas = filasElegidas();
      filas.forEach(({ i, fila }) => {
        const it = d.items[i];
        const cost = app.redondear(app.toNumber(fila("cost").value) * factor);
        const costos = { cost, margin: margen, priceIncIGV: app.redondear(cost * (1 + margen / 100)) };
        const donde = fila("destino").value;
        if (donde !== "") {
          const actual = state.items[Number(donde)];
          Object.assign(actual, costos);
          actual.brand ||= texto(it.marca);
          actual.model ||= texto(it.modelo);
          actual.origin ||= texto(it.procedencia);
        } else {
          state.items.push({
            ...itemVacio(), ...costos,
            desc: fila("desc").value.trim(), cant: app.toNumber(it.cantidad ?? 1), unit: texto(it.unidad) || "UND",
            brand: texto(it.marca), model: texto(it.modelo), origin: texto(it.procedencia)
          });
        }
      });
      terminar(`Costos aplicados a ${filas.length} ítem(s).`);
    });
  }

  const itemVacio = () => ({ desc: "", cant: 1, priceIncIGV: 0, unit: "UND", image: null, brand: "", model: "", origin: "", specs: "", cost: 0, margin: 0 });

  function filasElegidas() {
    return [...document.querySelectorAll("#iaCuerpo [data-fila]")]
      .map(tr => ({ i: Number(tr.dataset.fila), fila: (c) => tr.querySelector(`[data-c="${c}"]`) }))
      .filter(({ fila }) => fila("usar").checked);
  }

  function terminar(mensaje) {
    app.renderItems();
    app.syncPreview();
    refrescar();
    cerrarIa();
    app.avisar(mensaje);
  }

  // ── Inicio ───────────────────────────────────────────────
  function refrescar() {
    pintarPistas();
    pintarDocs();
    alertas();
  }

  async function cargarHistorial() {
    try {
      usarHistorial(await app.supabase("cotizaciones?order=created_at.desc"));
      sugerirNumero();
    } catch (e) {
      console.error("No se pudo cargar el historial:", e);
      app.avisar("Sin conexión con el historial: no hay precios anteriores ni número automático", "error");
    }
  }

  function iniciar() {
    app = window.Cotizador;
    ({ $, state } = app);

    $("btnIaReq").addEventListener("click", () => abrirIa("requerimiento"));
    $("btnIaProv").addEventListener("click", () => abrirIa("proveedor"));
    document.querySelectorAll("[data-ia-cerrar]").forEach(el => el.addEventListener("click", cerrarIa));
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarIa(); });

    let espera;
    $("quoteForm").addEventListener("input", () => {
      clearTimeout(espera);
      espera = setTimeout(() => { pintarPistas(); alertas(); }, 300);
    });
    $("btnToggleIgv").addEventListener("click", refrescar);
    // Agregar o quitar ítems vuelve a dibujar la lista: se reponen las pistas de precio
    new MutationObserver(() => pintarPistas()).observe($("itemsBody"), { childList: true });

    // Al elegir un producto del catálogo se completa el precio si estaba vacío
    $("itemsBody").addEventListener("change", (e) => {
      if (e.target.dataset.k !== "desc") return;
      const i = Number(e.target.dataset.i);
      const p = catalogo.find(x => x.clave === normalizar(e.target.value));
      if (p && !state.items[i].priceIncIGV && p.moneda === app.getCurrency()) usarProducto(i, p);
    });

    $("margenTodos").addEventListener("change", (e) => {
      const margen = app.toNumber(e.target.value);
      const conCosto = state.items.filter(it => it.cost > 0);
      if (e.target.value === "") return;
      if (!conCosto.length) { app.avisar("Primero escribe el costo de los ítems", "error"); return; }
      conCosto.forEach(it => {
        it.margin = margen;
        it.priceIncIGV = app.redondear(it.cost * (1 + margen / 100));
      });
      localStorage.setItem("margenHabitual", margen);
      app.renderItems();
      app.syncPreview();
      refrescar();
      app.avisar(`Margen de ${margen}% aplicado a ${conCosto.length} ítem(s)`);
    });

    $("companySelect").addEventListener("change", () => { sugerirNumero(); alertas(); });
    $("historySearch").addEventListener("input", (e) => {
      const buscado = e.target.value.toLowerCase().trim();
      document.querySelectorAll("#historyList .history-item").forEach(el => {
        el.style.display = el.dataset.buscar.includes(buscado) ? "" : "none";
      });
    });

    window.addEventListener("historial", (e) => { usarHistorial(e.detail); $("historySearch").value = ""; });
    window.addEventListener("cotizacion-guardada", cargarHistorial);
    window.addEventListener("cotizacion-cargada", refrescar);
    window.addEventListener("cotizacion-nueva", () => { $("quoteNo").value = ""; sugerirNumero(); });

    cargarHistorial();
  }

  if (window.Cotizador) iniciar();
  else window.addEventListener("cotizador-listo", iniciar, { once: true });
})();
