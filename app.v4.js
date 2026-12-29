(function () {
  const $ = (id) => document.getElementById(id);

  // Check for maintenance mode (for Vercel/Static hosting compatibility)
  async function checkMaintenance() {
    try {
      const response = await fetch('settings.json?t=' + Date.now());
      if (!response.ok) return;
      const settings = await response.json();
      if (settings.maintenance) {
        window.location.href = 'maintenance.html';
      }
    } catch (e) {
      console.warn('Could not check maintenance status');
    }
  }

  const state = {
    items: [],
    companies: [],
    selectedCompany: null,
    quoteId: null, // id en Supabase de la cotización abierta (null = nueva)
    docs: []       // documentos que pide la entidad: { nombre, listo }
  };

  // Campos de texto de cada ítem; el resto son números
  const CAMPOS_TEXTO = ["desc", "unit", "brand", "model", "origin", "specs"];

  // Load companies from JSON
  async function loadCompanies() {
    try {
      const response = await fetch('companies.json');
      if (!response.ok) throw new Error('Failed to load companies');
      const data = await response.json();
      state.companies = data.companies || [];

      // Populate selector
      const select = $("companySelect");
      if (select && state.companies.length > 0) {
        select.innerHTML = state.companies.map(c =>
          `<option value="${c.id}">${c.nombre_comercial}</option>`
        ).join('');

        // Load last selected company from localStorage or select first
        const savedId = localStorage.getItem('selectedCompanyId');
        const companyToSelect = state.companies.find(c => c.id === savedId) || state.companies[0];
        selectCompany(companyToSelect.id);
      }
    } catch (error) {
      console.error('Error loading companies:', error);
      // Fallback: use default hardcoded data
      state.selectedCompany = {
        id: 'dtg',
        ruc: '20601030013',
        nombre_comercial: 'DIGITAL TRADE GROUP',
        tagline: 'TECHNOLOGY & IMPORTS',
        logo: 'assets/logo.jpeg',
        banco: 'BCP',
        cuenta: '1917234591075',
        cci: '00219100723459107555',
        titular: 'DIGITAL WAVE IMPORTS SAC'
      };
    }
  }

  // Select and apply company
  function selectCompany(companyId) {
    const company = state.companies.find(c => c.id === companyId);
    if (!company) return;

    state.selectedCompany = company;
    localStorage.setItem('selectedCompanyId', companyId);

    // Update selector value
    const select = $("companySelect");
    if (select) select.value = companyId;

    // Inject template for this company
    const pdfRoot = $("pdfRoot");
    const tmplId = `tmpl-${companyId === 'dtg' ? 'dtg' : companyId}`;
    const template = $(tmplId);

    // If we have a matching template, inject it. Otherwise fallback to DTG template
    if (pdfRoot) {
      pdfRoot.innerHTML = '';
      if (template) {
        pdfRoot.appendChild(template.content.cloneNode(true));
      } else if ($("tmpl-dtg")) {
        pdfRoot.appendChild($("tmpl-dtg").content.cloneNode(true));
      }
    }

    // Update branding
    updateBranding();

    // Apply company theme
    applyTheme(company);

    // Sync preview logic to populate the newly injected template nodes
    syncPreview();
  }

  function applyTheme(company) {
    if (!company.theme) return;

    const root = document.documentElement;
    const t = company.theme;

    // Titular
    const titularEl = document.getElementById('sheetTitular');
    if (titularEl) { // Added check for titularEl existence
      if (t.titular) {
        titularEl.textContent = t.titular;
        titularEl.style.display = 'block';
      } else {
        titularEl.style.display = 'none';
      }
    }

    // Document Title (Cotización vs Proforma)
    const docTitleLabelv = document.getElementById('documentTitleLabel');
    if (docTitleLabelv) {
      docTitleLabelv.textContent = company.documentTitle || "COTIZACIÓN";
    }

    // Dynamic Labels (Señores/Cliente vs Producto/Nombre)
    const labels = company.labels || {};
    const labelClientRel = document.getElementById('label_client');
    if (labelClientRel) labelClientRel.textContent = labels.client || "Señores:";

    const labelItemRel = document.getElementById('label_item_header');
    if (labelItemRel) labelItemRel.textContent = labels.itemHeader || "DESCRIPCIÓN";

    // Set Theme Variables
    root.style.setProperty('--theme-primary', t.primary);
    root.style.setProperty('--theme-secondary', t.secondary);
    root.style.setProperty('--theme-accent', t.accent);
    root.style.setProperty('--theme-header-font', t.headerFont);
    root.style.setProperty('--theme-body-font', t.bodyFont);
    root.style.setProperty('--theme-header-weight', t.headerWeight);

    // Update App Interface Accents
    root.style.setProperty('--accent', t.accent);

    // Toggle specific fields for Global Import
    if (company.id === 'global') {
      if ($("currencySelectWrap")) $("currencySelectWrap").style.display = "none";
      if ($("currencyInputWrap")) $("currencyInputWrap").style.display = "block";
    } else {
      if ($("currencySelectWrap")) $("currencySelectWrap").style.display = "block";
      if ($("currencyInputWrap")) $("currencyInputWrap").style.display = "none";
    }

    // Apply Layout Variant (New)
    const sheetRoot = document.getElementById("pdfRoot");
    if (sheetRoot) {
      // Remove previous layout classes
      sheetRoot.classList.remove('layout-inverted', 'layout-standard');

      // Add new layout class if defined
      if (t.layout) {
        sheetRoot.classList.add(`layout-${t.layout}`);
      }

      // Footer Classes
      sheetRoot.classList.remove('footer-hidden', 'footer-small');
      if (t.footerStyle) {
        sheetRoot.classList.add(`footer-${t.footerStyle}`);
      }

      // Final design is flat: no dynamic radii or shadows
      sheetRoot.style.setProperty('--theme-radius', '0px');
      sheetRoot.classList.remove('shadow-active');

      if (t.quoteFont) {
        sheetRoot.style.setProperty('--theme-quote-font', t.quoteFont);
      } else {
        sheetRoot.style.removeProperty('--theme-quote-font');
      }

      if (t.quoteTitleFont) {
        sheetRoot.style.setProperty('--theme-quote-title-font', t.quoteTitleFont);
      } else {
        sheetRoot.style.removeProperty('--theme-quote-title-font');
      }
    }
  }

  // Update all branding elements
  function updateBranding() {
    const c = state.selectedCompany;
    if (!c) return;

    // Update topbar logo and name
    const brandLogo = $("brandLogo");
    const brandName = $("brandName");
    const brandTag = $("brandTag");

    if (brandLogo) brandLogo.src = c.logo;
    if (brandName) brandName.textContent = c.nombre_comercial;
    if (brandTag) brandTag.textContent = c.tagline;

    // Update PDF preview logo and name
    const sheetLogo = $("sheetLogo");
    const sheetBrandName = $("sheetBrandName");
    const sheetContactInfo = $("sheetContactInfo");
    const sheetEmail = $("sheetEmail");

    if (sheetLogo) sheetLogo.src = c.logo;
    if (sheetBrandName) sheetBrandName.textContent = c.nombre_comercial;

    // Update PDF header contact info (RUC, Celular, Email, Address)
    if (sheetContactInfo) {
      let contactHtml = `<div>RUC: ${c.ruc}</div>`;
      if (c.celular && c.celular.trim().length > 0) {
        contactHtml += `<div>TELF: ${c.celular}</div>`;
      }
      sheetContactInfo.innerHTML = contactHtml;
    }
    if (sheetEmail) sheetEmail.textContent = c.correo ? `EMAIL: ${c.correo}` : '';

    // Populate address in header
    const sheetAddress = $("sheetAddress");
    if (sheetAddress) sheetAddress.textContent = c.direccion ? `DIR: ${c.direccion}` : '';

    // Populate company RUC in the quote box
    const sheetRUC = $("sheetRUC");
    if (sheetRUC) sheetRUC.textContent = c.ruc || '—';

    // Update footer signature
    const footerBrandName = $("footerBrandName");
    const footerBrandTag = $("footerBrandTag");

    if (footerBrandName) footerBrandName.textContent = c.nombre_comercial;
    if (footerBrandTag) footerBrandTag.textContent = c.tagline;

    // Update bank information
    const bankAccount = $("bankAccount");
    const bankCCI = $("bankCCI");
    const bankHolder = $("bankHolder");
    const bankNameText = $("bankNameText");

    if (bankAccount) bankAccount.innerHTML = `CTA CORRIENTE<br>${c.banco} ${c.cuenta}`;
    if (bankCCI) bankCCI.textContent = `CCI ${c.cci}`;
    if (bankHolder) bankHolder.textContent = c.titular;
    if (bankNameText) bankNameText.textContent = c.banco || 'BCP';

    // Hide benefits for RUC starting with 10
    const benefitsSection = document.querySelector('.benefits');
    if (benefitsSection) {
      if (c.ruc && c.ruc.toString().startsWith('10')) {
        benefitsSection.style.display = 'none';
      } else {
        benefitsSection.style.display = 'block';
      }
    }

    console.log('✓ Branding updated:', c.nombre_comercial);
  }

  function todayISO() {
    const d = new Date();
    const off = d.getTimezoneOffset();
    const local = new Date(d.getTime() - off * 60 * 1000);
    return local.toISOString().slice(0, 10);
  }

  function getCurrency() {
    return (state.selectedCompany?.id === 'global') ? ($("currencyInput")?.value || "S/") : ($("currency")?.value || "S/");
  }

  function fmtMoney(value, includeCurrency = true) {
    const curr = includeCurrency ? getCurrency() : '';
    const n = Number(value || 0);
    // Keep it simple and PDF-safe (no Intl locale dependence for canvas)
    const fixed = n.toFixed(2);
    const formatted = fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return curr ? `${curr} ${formatted}` : formatted;
  }

  // Number only (no currency symbol) — for the classic totals box
  function fmtNum(value) {
    const n = Number(value || 0);
    const fixed = n.toFixed(2);
    return fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function toNumber(v) {
    const n = Number(String(v).replace(/,/g, '').trim());
    return isFinite(n) ? n : 0;
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  // ── Número a letras (Español, Soles/Dólares) ──────────────
  function numberToWords(amount, currency) {
    const ones = ['', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE',
      'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE', 'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE',
      'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO', 'VEINTISÉIS', 'VEINTISIETE',
      'VEINTIOCHO', 'VEINTINUEVE'];
    const tens = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
    const hundreds = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS',
      'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

    function toWords(n) {
      if (n === 0) return 'CERO';
      const partes = [];
      const millones = Math.floor(n / 1000000);
      const miles = Math.floor((n % 1000000) / 1000);
      let resto = n % 1000;
      if (millones) partes.push(millones === 1 ? 'UN MILLÓN' : `${toWords(millones)} MILLONES`);
      if (miles) partes.push(miles === 1 ? 'MIL' : `${toWords(miles)} MIL`);
      if (resto === 100) {
        partes.push('CIEN');
        resto = 0;
      } else if (resto > 100) {
        partes.push(hundreds[Math.floor(resto / 100)]);
        resto %= 100;
      }
      if (resto >= 30) partes.push(tens[Math.floor(resto / 10)] + (resto % 10 ? ` Y ${ones[resto % 10]}` : ''));
      else if (resto > 0) partes.push(ones[resto]);
      return partes.join(' ');
    }

    // Se trabaja en céntimos para que las letras coincidan siempre con el total impreso
    const centimos = Math.round((Number(amount || 0) + Number.EPSILON) * 100);
    const intPart = Math.floor(centimos / 100);
    const decPart = centimos % 100;
    const dolares = currency === '$';
    let result = `${toWords(intPart)} ${intPart === 1 ? (dolares ? 'DÓLAR' : 'SOL') : (dolares ? 'DÓLARES' : 'SOLES')}`;
    if (intPart > 0 && intPart % 1000000 === 0) result = result.replace(/ (\S+)$/, ' DE $1');
    if (decPart > 0) result += ` CON ${toWords(decPart)} ${decPart === 1 ? (dolares ? 'CENTAVO' : 'CÉNTIMO') : (dolares ? 'CENTAVOS' : 'CÉNTIMOS')}`;
    return result;
  }

  function addItem(prefill) {
    const item = {
      desc: prefill?.desc ?? "",
      cant: prefill?.cant ?? 1,
      priceIncIGV: prefill?.priceIncIGV ?? 0,
      unit: prefill?.unit ?? "UND",
      image: prefill?.image ?? null,
      brand: prefill?.brand ?? "",
      model: prefill?.model ?? "",
      origin: prefill?.origin ?? "",
      specs: prefill?.specs ?? "",
      cost: prefill?.cost ?? 0,
      margin: prefill?.margin ?? 0
    };
    state.items.push(item);
    renderItems();
    syncPreview();
  }

  function removeItem(idx) {
    state.items.splice(idx, 1);
    renderItems();
    syncPreview();
  }

  function handleImageUpload(file, itemIndex) {
    if (!file || !file.type.startsWith('image/')) {
      alert('Por favor selecciona un archivo de imagen válido (JPG, PNG, etc.)');
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        // Redimensionar imagen a máximo 100x100px manteniendo proporción
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');

        const maxSize = 100;
        let width = img.width;
        let height = img.height;

        if (width > height && width > maxSize) {
          height = (height / width) * maxSize;
          width = maxSize;
        } else if (height > maxSize) {
          width = (width / height) * maxSize;
          height = maxSize;
        }

        canvas.width = width;
        canvas.height = height;
        ctx.drawImage(img, 0, 0, width, height);

        // Convertir a base64
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);

        // Actualizar item
        state.items[itemIndex].image = dataUrl;
        renderItems();
        syncPreview();
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function renderItems() {
    const body = $("itemsBody");
    body.innerHTML = "";

    state.items.forEach((it, idx) => {
      const row = document.createElement("div");
      row.className = "itemRow";

      row.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <div style="font-weight: 700; color: var(--muted); font-size: 14px;">Ítem #${idx + 1}</div>
        </div>
        <div class="field">
          <label>Imagen (opcional)</label>
          <div class="image-upload">
            ${it.image ? `
              <img src="${it.image}" alt="Imagen del ítem" class="item-thumbnail" />
              <button class="btnRemoveImage" data-i="${idx}" type="button" title="Eliminar imagen">✕ Eliminar</button>
            ` : `
              <input type="file" accept="image/*" class="imageInput" data-i="${idx}" />
              <span style="font-size: 11px; color: #667085;">JPG, PNG - Máx 5MB</span>
            `}
          </div>
        </div>
        <div class="field">
          <label>Descripción</label>
          <input data-k="desc" data-i="${idx}" list="catalogoProductos" placeholder="Descripción del producto/servicio" value="${escapeHtml(it.desc)}" />
          <div class="item-hint" data-hint="${idx}"></div>
        </div>
        <div class="item-grid3">
          <div class="field"><label>Marca</label><input data-k="brand" data-i="${idx}" value="${escapeHtml(it.brand)}" /></div>
          <div class="field"><label>Modelo</label><input data-k="model" data-i="${idx}" value="${escapeHtml(it.model)}" /></div>
          <div class="field"><label>Procedencia</label><input data-k="origin" data-i="${idx}" value="${escapeHtml(it.origin)}" /></div>
        </div>
        <div class="field">
          <label>Especificaciones (salen en el PDF)</label>
          <textarea data-k="specs" data-i="${idx}" rows="2" placeholder="Opcional">${escapeHtml(it.specs)}</textarea>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          <div class="field">
            <label>Cantidad</label>
            <input data-k="cant" data-i="${idx}" type="number" min="0" step="0.01" value="${escapeHtml(it.cant)}" />
          </div>
          <div class="field">
            <label>Unidad</label>
            <input data-k="unit" data-i="${idx}" placeholder="UND" value="${escapeHtml(it.unit)}" />
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          <div class="field item-privado">
            <label>Costo (solo lo ves tú)</label>
            <input data-k="cost" data-i="${idx}" type="number" min="0" step="0.01" value="${escapeHtml(it.cost || "")}" placeholder="0.00" />
          </div>
          <div class="field item-privado">
            <label>Margen %</label>
            <input data-k="margin" data-i="${idx}" type="number" step="0.01" value="${escapeHtml(it.margin || "")}" placeholder="0" />
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px;">
          <div class="field">
            <label>Precio</label>
            <input data-k="priceIncIGV" data-i="${idx}" type="number" min="0" step="0.01" value="${escapeHtml(it.priceIncIGV)}" />
          </div>
          <div class="field">
            <label>Total</label>
            <input disabled class="importe-field" data-i="${idx}" value="${(toNumber(it.cant) * toNumber(it.priceIncIGV)).toFixed(2)}" />
          </div>
        </div>
        <button class="btnDel" type="button" title="Eliminar">✕</button>
      `;

      row.querySelector(".btnDel").addEventListener("click", () => removeItem(idx));

      // Handle image input
      const imageInput = row.querySelector('.imageInput');
      if (imageInput) {
        imageInput.addEventListener('change', (e) => {
          const file = e.target.files[0];
          if (file) {
            handleImageUpload(file, idx);
          }
        });
      }

      // Handle image removal
      const btnRemoveImage = row.querySelector('.btnRemoveImage');
      if (btnRemoveImage) {
        btnRemoveImage.addEventListener('click', () => {
          state.items[idx].image = null;
          renderItems();
          syncPreview();
        });
      }

      row.querySelectorAll("[data-k]").forEach(inp => {
        inp.addEventListener("input", (e) => {
          const k = e.target.getAttribute("data-k");
          const i = Number(e.target.getAttribute("data-i"));
          state.items[i][k] = CAMPOS_TEXTO.includes(k) ? e.target.value : toNumber(e.target.value);
          vincularCosto(i, k);

          // Only update the importe field for this row, don't re-render everything
          if (["cant", "priceIncIGV", "cost", "margin"].includes(k)) {
            const importeField = document.querySelector(`.importe-field[data-i="${i}"]`);
            if (importeField) {
              importeField.value = (toNumber(state.items[i].cant) * toNumber(state.items[i].priceIncIGV)).toFixed(2);
            }
          }

          syncPreview();
        });
      });

      body.appendChild(row);
    });
  }

  // Costo + margen -> precio; si se cambia el precio, se recalcula el margen
  function vincularCosto(i, campo) {
    const it = state.items[i];
    if (!(it.cost > 0)) return;
    let destino;
    if (campo === "cost" || campo === "margin") {
      it.priceIncIGV = redondear(it.cost * (1 + toNumber(it.margin) / 100));
      destino = "priceIncIGV";
    } else if (campo === "priceIncIGV") {
      it.margin = redondear((it.priceIncIGV / it.cost - 1) * 100);
      destino = "margin";
    } else return;
    const inp = document.querySelector(`#itemsBody [data-k="${destino}"][data-i="${i}"]`);
    if (inp) inp.value = it[destino];
  }

  function redondear(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  // Modos de IGV: add = se suma al total · included = ya está en el precio · none = sin IGV
  const MODOS_IGV = {
    add: { boton: "+ IGV", nota: "* Los precios unitarios NO INCLUYEN IGV (se agrega en el total)" },
    included: { boton: "IGV incluido", nota: "* Los precios unitarios de los productos INCLUYEN IGV" },
    none: { boton: "Sin IGV", nota: "* Precios sin IGV" }
  };

  function getIgvMode() {
    return $("btnToggleIgv")?.getAttribute("data-igv") || "add";
  }

  function setIgvMode(modo) {
    const btn = $("btnToggleIgv");
    if (!btn) return;
    const m = MODOS_IGV[modo] ? modo : "add";
    btn.setAttribute("data-igv", m);
    btn.textContent = MODOS_IGV[m].boton;
    btn.classList.toggle("is-sin-igv", m === "none");
  }

  function computeTotals() {
    let subtotal = state.items.reduce((acc, it) => acc + toNumber(it.cant) * toNumber(it.priceIncIGV), 0);
    const discount = toNumber($("discount").value);
    let taxable = Math.max(0, subtotal - discount);

    let rate = toNumber($("taxRate").value) / 100;
    const btnToggleIgv = $("btnToggleIgv");
    if (btnToggleIgv && btnToggleIgv.getAttribute("data-igv") === "none") {
      rate = 0;
    }
    // Precios con IGV incluido: se separa la base para que el total sea la suma de los ítems
    if (getIgvMode() === "included") {
      taxable = taxable / (1 + rate);
      subtotal = subtotal / (1 + rate);
    }

    let tax = taxable * rate;
    let total = taxable + tax;

    // Manual Subtotal Override
    const manualSubVal = toNumber($("manualSubtotal").value);
    if ($("manualSubtotal").value !== "" && manualSubVal !== 0) {
      subtotal = manualSubVal;
      taxable = Math.max(0, subtotal - discount);
      tax = taxable * rate;
      total = taxable + tax;
    }

    // Manual IGV Override
    const manualIGVVal = toNumber($("manualIGV").value);
    if ($("manualIGV").value !== "" && manualIGVVal !== 0) {
      tax = manualIGVVal;
      total = taxable + tax;
    }

    // Manual Total Override
    const manualTotalVal = toNumber($("manualTotal").value);
    if ($("manualTotal").value.trim() !== "" && manualTotalVal !== 0) {
      total = manualTotalVal;
    }

    return {
      subtotal,
      discount,
      tax,
      total,
      isManual: $("manualTotal").value !== "" || $("manualSubtotal").value !== "" || $("manualIGV").value !== ""
    };
  }

  function setText(id, value) {
    const el = $(id);
    if (!el) return;
    const text = (value && String(value).trim().length) ? String(value) : "—";
    el.textContent = text;
  }

  // Fetch RUC data from API and autocomplete fields
  async function fetchRUCData(ruc) {
    // Validate RUC format (11 digits for Peru)
    if (!ruc || ruc.length !== 11 || !/^\d{11}$/.test(ruc)) {
      return;
    }

    // Use local proxy to avoid CORS issues
    const apiUrl = `/api/ruc/${ruc}`;

    try {
      const response = await fetch(apiUrl, {
        method: 'GET',
        headers: {
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        throw new Error(`API error: ${response.status}`);
      }

      const apiResponse = await response.json();

      // Handle both API formats:
      // 1. Decolecta API: { razon_social, direccion, departamento, ... }
      // 2. Consultaruc API: { response: true, result: { razon_social, estado, condicion } }
      let data;

      if (apiResponse.result && apiResponse.response) {
        // consultaruc.win format (fallback API)
        data = apiResponse.result;
        console.log('Using consultaruc.win data (basic info only)');
      } else if (apiResponse.razon_social) {
        // decolecta.com format (primary API with full data)
        data = apiResponse;
        console.log('Using decolecta.com data (full info)');
      } else {
        throw new Error('No se encontró información para este RUC');
      }

      // Autocomplete name field (available in both APIs)
      if (data && data.razon_social) {
        const clientNameInput = $("clientName");
        if (clientNameInput) {
          clientNameInput.value = data.razon_social || '';
          clientNameInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }

      // Address fields (only available in decolecta API)
      if (data && data.direccion) {
        const addressInput = $("clientAddress");
        if (addressInput) {
          let fullAddress = '';

          // Use the direccion field directly if it's not "-"
          if (data.direccion && data.direccion !== '-') {
            fullAddress = data.direccion;
          } else {
            // Build address from individual components
            const parts = [];

            if (data.via_tipo && data.via_tipo !== '-') parts.push(data.via_tipo);
            if (data.via_nombre && data.via_nombre !== '-') parts.push(data.via_nombre);
            if (data.numero && data.numero !== '-') parts.push('NRO. ' + data.numero);
            if (data.interior && data.interior !== '-') parts.push('INT. ' + data.interior);
            if (data.zona_tipo && data.zona_tipo !== '-') parts.push(data.zona_tipo);
            if (data.manzana && data.manzana !== '-') parts.push('MZ. ' + data.manzana);
            if (data.lote && data.lote !== '-') parts.push('LT. ' + data.lote);

            fullAddress = parts.join(' ');

            // If no address components, use distrito/provincia/departamento as fallback
            if (!fullAddress) {
              const locationParts = [];
              if (data.distrito && data.distrito !== '-') locationParts.push(data.distrito);
              if (data.provincia && data.provincia !== '-' && data.provincia !== data.distrito) {
                locationParts.push(data.provincia);
              }
              if (data.departamento && data.departamento !== '-' && data.departamento !== data.provincia) {
                locationParts.push(data.departamento);
              }
              fullAddress = locationParts.join(', ');
            }
          }

          addressInput.value = fullAddress;
          addressInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }

      // Department field (only available in decolecta API)
      if (data && data.departamento) {
        const deptInput = $("clientDepartment");
        if (deptInput) {
          deptInput.value = data.departamento || '';
          deptInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }

      // District field (only available in decolecta API)
      if (data && data.distrito) {
        const districtInput = $("clientDistrict");
        if (districtInput) {
          districtInput.value = data.distrito || '';
          districtInput.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }

      console.log('RUC data loaded successfully:', data.razon_social);
    } catch (error) {
      console.warn('Error fetching RUC data:', error.message);
      console.warn('You can still enter the data manually.');
      // Silently fail - user can still enter data manually
    }
  }

  function syncPreview() {
    // Meta
    setText("p_quoteNo", $("quoteNo").value);
    setText("p_quoteDate", $("quoteDate").value ? $("quoteDate").value.split("-").reverse().join("/") : "");

    // Cliente
    setText("p_clientName", $("clientName").value);
    setText("p_clientDoc", $("clientDoc").value);
    setText("p_clientAttn", $("clientAttn").value);
    setText("p_clientAddress", $("clientAddress").value);
    setText("p_clientDepartment", $("clientDepartment").value);
    setText("p_clientDistrict", $("clientDistrict").value);
    setText("p_currency", getCurrency());
    setText("p_validity", $("validity")?.value || "15 días calendario");

    // Condiciones
    setText("p_paymentTerms", $("paymentTerms").value);
    setText("p_delivery", $("delivery").value);
    setText("p_delivery_foot", $("deliveryPlace").value);
    document.querySelectorAll("#pdfRoot .classic-igv-note").forEach(el => { el.textContent = MODOS_IGV[getIgvMode()].nota; });
    renderRequerimiento();

    // Items preview
    const pBody = $("p_itemsBody");
    pBody.innerHTML = "";
    if (state.items.length === 0) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td colspan="6" style="color:#667085;font-size:11px;padding:10px 6px;text-align:center;">(Sin ítems)</td>`;
      pBody.appendChild(tr);
    } else {
      state.items.forEach((it, idx) => {
        const amount = toNumber(it.cant) * toNumber(it.priceIncIGV);
        const tr = document.createElement("tr");

        let descHtml = `<div style="font-weight:700;font-size:10px;">${escapeHtml(it.desc || '')}</div>`;
        const ficha = [["Marca", it.brand], ["Modelo", it.model], ["Procedencia", it.origin]]
          .filter(([, v]) => v && String(v).trim())
          .map(([k, v]) => `${k}: ${escapeHtml(v)}`).join(" · ");
        if (ficha) descHtml += `<div class="item-ficha">${ficha}</div>`;
        if (it.specs && it.specs.trim()) descHtml += `<div class="item-specs">${escapeHtml(it.specs)}</div>`;

        const imgHtml = it.image ? `<img src="${it.image}" style="max-height: 40px; border-radius: 4px;"/>` : '';
        const cId = state.selectedCompany?.id || 'dtg';
        let trHtml = '';

        if (cId === 'interlab') {
          trHtml = `
            <td class="ct-item">${idx + 1}</td>
            <td class="ct-code">-</td>
            <td class="ct-cant">${escapeHtml(String(it.cant))}</td>
            <td class="ct-um">${escapeHtml(it.unit || 'UND')}</td>
            <td class="ct-desc">${descHtml}</td>
            <td class="ct-image" style="text-align:center; vertical-align:middle;">${imgHtml}</td>
            <td class="ct-price">${fmtMoney(it.priceIncIGV)}</td>
            <td class="ct-total">${fmtMoney(amount)}</td>
          `;
        } else if (cId === 'coldfrog') {
          trHtml = `
            <td class="ct-image" style="text-align:center; vertical-align:middle; width:50px;">${imgHtml}</td>
            <td class="ct-desc">${descHtml}</td>
            <td class="ct-cant">${escapeHtml(String(it.cant))}</td>
            <td class="ct-um">${escapeHtml(it.unit || 'UND')}</td>
            <td class="ct-price">${fmtMoney(it.priceIncIGV)}</td>
            <td class="ct-total">${fmtMoney(amount)}</td>
          `;
        } else if (cId === 'iceberg') {
          trHtml = `
            <td class="ct-image" style="text-align:center; vertical-align:middle; width:50px;">${imgHtml}</td>
            <td class="ct-desc">${descHtml}</td>
            <td class="ct-cant">${escapeHtml(String(it.cant))}</td>
            <td class="ct-price">${fmtMoney(it.priceIncIGV)}</td>
            <td class="ct-total">${fmtMoney(amount)}</td>
          `;
        } else if (cId === 'global') {
          trHtml = `
            <td class="ct-item">${idx + 1}</td>
            <td class="ct-image" style="text-align:center; vertical-align:middle; width:50px;">${imgHtml}</td>
            <td class="ct-desc">${descHtml}</td>
            <td class="ct-price">${fmtMoney(it.priceIncIGV, false)}</td>
            <td class="ct-cant">${escapeHtml(String(it.cant))}</td>
            <td class="ct-total">${fmtMoney(amount, false)}</td>
          `;
        } else {
          // default (dtg)
          trHtml = `
            <td class="ct-item">${idx + 1}</td>
            <td class="ct-image" style="text-align:center; vertical-align:middle; width:50px;">${imgHtml}</td>
            <td class="ct-desc">${descHtml}</td>
            <td class="ct-um">${escapeHtml(it.unit || 'UND')}</td>
            <td class="ct-cant">${escapeHtml(String(it.cant))}</td>
            <td class="ct-price">${fmtMoney(it.priceIncIGV)}</td>
            <td class="ct-total">${fmtMoney(amount)}</td>
          `;
        }

        tr.innerHTML = trHtml;
        pBody.appendChild(tr);
      });
    }

    // Amount in words
    const totForWords = computeTotals();
    const curr = getCurrency();
    const pAmountWords = $("p_amountWords");
    if (pAmountWords) {
      pAmountWords.textContent = numberToWords(totForWords.total, curr);
    }

    // Totals
    const t = computeTotals();
    const pSubtotal = $("p_subtotal");
    const pIgv = $("p_igv");
    const pTotal = $("p_total");

    if (pSubtotal && document.activeElement !== pSubtotal) {
      pSubtotal.textContent = fmtNum(t.subtotal);
    }
    if ($("p_tax_rate")) {
      const btnToggleIgv = $("btnToggleIgv");
      $("p_tax_rate").textContent = (btnToggleIgv && btnToggleIgv.getAttribute("data-igv") === "none") ? "0" : $("taxRate").value;
    }
    if (pIgv && document.activeElement !== pIgv) {
      pIgv.textContent = fmtNum(t.tax);
    }

    // Only update p_total if it's not being edited to avoid losing cursor position
    if (pTotal && document.activeElement !== pTotal) {
      pTotal.textContent = fmtNum(t.total);
    }
  }


  // Bloque del requerimiento al pie del PDF: solo aparece si hay datos de la entidad
  function renderRequerimiento() {
    const root = $("pdfRoot");
    if (!root) return;
    let bloque = $("p_requerimiento");
    const valor = (id) => ($(id)?.value || "").trim();
    const filas = [
      ["Requerimiento N°", valor("reqNo")],
      ["Objeto", valor("reqObject")],
      ["Garantía", valor("warranty")],
      // La plantilla de DTG ya tiene su propia línea de lugar de entrega
      ["Lugar de entrega", $("p_delivery_foot") ? "" : valor("deliveryPlace")]
    ].filter(([, v]) => v);

    if (!filas.length) {
      if (bloque) bloque.remove();
      return;
    }
    // Datos que la entidad necesita y que algunas plantillas no muestran
    if (!$("p_validity")) filas.push(["Vigencia de la oferta", valor("validity")]);
    if (!$("p_paymentTerms") && valor("paymentTerms")) filas.push(["Forma de pago", valor("paymentTerms")]);

    if (!bloque) {
      bloque = document.createElement("div");
      bloque.id = "p_requerimiento";
      bloque.className = "req-bloque";
      root.appendChild(bloque);
    }
    bloque.innerHTML = filas.filter(([, v]) => v)
      .map(([k, v]) => `<div><strong>${k}:</strong> ${escapeHtml(v)}</div>`).join("");
  }

  function validateBeforeGenerate() {
    // Basic required fields
    const required = [
      { id: "quoteNo", label: "N° Cotización" },
      { id: "quoteDate", label: "Fecha" },
      { id: "clientName", label: "Cliente" }
    ];
    const missing = required.filter(r => !($(r.id).value || "").trim().length).map(r => r.label);
    if (missing.length) {
      alert("Completa los campos requeridos:\n- " + missing.join("\n- "));
      return false;
    }
    if (state.items.length === 0) {
      alert("Agrega al menos 1 ítem.");
      return false;
    }
    return true;
  }

  async function generatePDF() {
    if (!validateBeforeGenerate()) return;
    const sinPrecio = state.items.filter(it => !(it.priceIncIGV > 0)).length;
    if (sinPrecio && !confirm(`${sinPrecio} ítem(s) no tienen precio. ¿Generar el PDF de todos modos?`)) return;

    const btnGenerate = $("btnGenerate");
    const originalText = btnGenerate.textContent;

    try {
      // Show loading state
      btnGenerate.disabled = true;
      btnGenerate.textContent = "Generando PDF...";
      btnGenerate.style.opacity = "0.6";

      // Ensure preview is up-to-date
      syncPreview();

      const element = $("pdfRoot");

      // Hide benefits text box border for clean PDF output
      const benefitsEl = $("benefitsText");
      const benefitsOrigBorder = benefitsEl ? benefitsEl.style.border : null;
      if (benefitsEl) benefitsEl.style.border = "none";

      const quoteNo = ($("quoteNo").value || "cotizacion").replace(/[^\w\-]+/g, "_");
      const filename = `${quoteNo}.pdf`;

      const opt = {
        margin: [8, 8, 8, 8], // mm
        filename: filename,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          allowTaint: true,
          backgroundColor: '#ffffff',
          logging: false,
          // Sin esto el PDF sale en blanco si la página está desplazada
          scrollX: 0,
          scrollY: 0
        },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'], before: '.page-break-before', avoid: ['tr', 'tbody tr', '.sheet__payment-totals', '.sheet__footer', '.totalBox', '.bankBox--static'] }
      };

      console.log("Generando PDF:", filename);

      // Se guarda antes de generar; si falla, el PDF se genera igual y se avisa
      const guardado = await guardarCotizacion();
      if (guardado.cancelado) {
        if (benefitsEl && benefitsOrigBorder !== null) benefitsEl.style.border = benefitsOrigBorder;
        btnGenerate.textContent = originalText;
        btnGenerate.style.opacity = "";
        btnGenerate.disabled = false;
        return;
      }

      // Generate PDF as blob (more reliable for downloads)
      const pdfBlob = await html2pdf().set(opt).from(element).output('blob');

      // Restore benefits border after PDF capture
      if (benefitsEl && benefitsOrigBorder !== null) benefitsEl.style.border = benefitsOrigBorder;

      // Create download link and trigger it
      const url = URL.createObjectURL(pdfBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();

      // Also open in new tab as fallback (in case download is blocked)
      setTimeout(() => {
        window.open(url, '_blank');
      }, 500);

      // Cleanup after a delay
      setTimeout(() => {
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }, 3000);

      console.log("✓ PDF generado exitosamente:", filename);

      // Show success message with instructions
      btnGenerate.textContent = "✓ PDF Generado!";
      btnGenerate.style.background = "#10b981";

      avisar(guardado.ok ? `PDF descargado: ${filename}` : `PDF descargado, pero NO se guardó en el historial: ${guardado.error}`, guardado.ok ? "ok" : "error");

      // Reset button after 3 seconds
      setTimeout(() => {
        btnGenerate.textContent = originalText;
        btnGenerate.style.background = "";
        btnGenerate.style.opacity = "";
        btnGenerate.disabled = false;
      }, 2000);

    } catch (err) {
      console.error("Error al generar PDF:", err);

      // Restore benefits border on error
      const benefitsElErr = $("benefitsText");
      if (benefitsElErr) benefitsElErr.style.border = "1px solid #d0d5dd";

      // Reset button
      btnGenerate.textContent = originalText;
      btnGenerate.style.opacity = "";
      btnGenerate.disabled = false;

      // Show detailed error
      alert(
        "❌ No se pudo generar el PDF.\n\n" +
        "Posibles causas:\n" +
        "• Asegúrate de estar usando http://127.0.0.1:8080 (NO file:///)\n" +
        "• Verifica que todos los campos estén completos\n" +
        "• Revisa la consola del navegador (F12) para más detalles\n\n" +
        "Error: " + err.message
      );
    }
  }

  // ── Historial en Supabase ─────────────────────────────────
  const SUPABASE_URL = "https://uoqszlvdibexcouzdemz.supabase.co";
  const SUPABASE_ANON_KEY = "sb_publishable_Nk0grjHAbyIt5HlmhT5Feg_mAMDZO7z";

  async function supabase(ruta, opciones = {}) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${ruta}`, {
      ...opciones,
      headers: {
        'apikey': SUPABASE_ANON_KEY,
        'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
        ...(opciones.headers || {})
      }
    });
    if (!res.ok) {
      const detalle = await res.json().catch(() => ({}));
      throw new Error(detalle.message || `HTTP ${res.status}`);
    }
    const texto = await res.text();
    return texto ? JSON.parse(texto) : null;
  }

  // Campos del formulario que se guardan y se recuperan tal cual
  const CAMPOS_FORM = ["quoteDate", "clientName", "clientDoc", "clientAttn", "clientAddress", "clientDepartment",
    "clientDistrict", "delivery", "deliveryPlace", "currency", "currencyInput", "validity", "warranty", "paymentTerms",
    "reqNo", "reqObject", "reqDeadline", "taxRate", "discount", "manualTotal", "manualSubtotal", "manualIGV"];

  function leerCotizacion() {
    // Toma los valores que están en pantalla para no guardar datos desactualizados
    document.querySelectorAll("#itemsBody [data-k][data-i]").forEach(inp => {
      const { k, i } = inp.dataset;
      if (state.items[i]) state.items[i][k] = CAMPOS_TEXTO.includes(k) ? inp.value : toNumber(inp.value);
    });

    const t = computeTotals();
    const form = {};
    CAMPOS_FORM.forEach(id => { form[id] = $(id)?.value ?? ""; });
    return {
      quote_no: $("quoteNo").value.trim(),
      company_id: state.selectedCompany?.id || "dtg",
      client_name: form.clientName || "Cliente",
      total: redondear(t.total),
      data: {
        v: 2,
        date: form.quoteDate || todayISO(),
        form,
        igvMode: getIgvMode(),
        benefits: $("benefitsText")?.innerText || "",
        docs: state.docs,
        client: { name: form.clientName, doc: form.clientDoc, addr: form.clientAddress, contact: form.clientAttn },
        items: state.items.map(item => ({ ...item })),
        totals: t,
        conditions: { validity: form.validity, delivery: form.delivery, warranty: form.warranty, currency: getCurrency() }
      }
    };
  }

  async function guardarCotizacion() {
    try {
      const cot = leerCotizacion();
      const filtro = `quote_no=eq.${encodeURIComponent(cot.quote_no)}&company_id=eq.${encodeURIComponent(cot.company_id)}`;
      const repetidas = await supabase(`cotizaciones?${filtro}&select=id,client_name`);
      const propia = repetidas.find(q => q.id === state.quoteId);
      const otra = repetidas.find(q => q.id !== state.quoteId);

      let id = propia?.id;
      if (!propia && otra) {
        if (!confirm(`El N° ${cot.quote_no} ya existe (${otra.client_name}).\n\nAceptar: reemplazar esa cotización.\nCancelar: volver para cambiar el número.`)) {
          return { ok: false, cancelado: true };
        }
        id = otra.id;
      }

      if (id) {
        await supabase(`cotizaciones?id=eq.${id}`, { method: 'PATCH', body: JSON.stringify(cot) });
      } else {
        const filas = await supabase('cotizaciones', { method: 'POST', headers: { 'Prefer': 'return=representation' }, body: JSON.stringify(cot) });
        id = filas?.[0]?.id ?? null;
      }
      state.quoteId = id;
      window.dispatchEvent(new Event("cotizacion-guardada"));
      return { ok: true };
    } catch (err) {
      console.error("No se pudo guardar la cotización:", err);
      return { ok: false, error: err.message };
    }
  }

  async function guardarDesdeBoton() {
    if (!validateBeforeGenerate()) return;
    const btn = $("btnSave");
    btn.disabled = true;
    const r = await guardarCotizacion();
    btn.disabled = false;
    if (r.cancelado) return;
    avisar(r.ok ? `Cotización ${$("quoteNo").value} guardada` : `No se guardó: ${r.error}`, r.ok ? "ok" : "error");
  }

  let avisoTimer;
  function avisar(texto, tipo = "ok") {
    const el = $("aviso");
    if (!el) return;
    el.textContent = texto;
    el.className = `aviso is-active aviso--${tipo}`;
    clearTimeout(avisoTimer);
    avisoTimer = setTimeout(() => el.classList.remove("is-active"), tipo === "error" ? 9000 : 4000);
  }

  function resetAll() {
    if (!confirm("¿Empezar una cotización nueva? Lo que no guardaste se pierde.")) return;
    $("quoteForm").reset();
    // reset() no limpia los campos ocultos
    ["manualSubtotal", "manualIGV"].forEach(id => { $(id).value = ""; });
    $("quoteDate").value = todayISO();
    setIgvMode("add");
    state.items = [];
    state.docs = [];
    state.quoteId = null;
    addItem({ desc: "", cant: 1, priceIncIGV: 0, unit: "UND" });
    syncPreview();
    window.dispatchEvent(new Event("cotizacion-cargada"));
    window.dispatchEvent(new Event("cotizacion-nueva"));
  }

  function handleExcelImport(e) {
    const file = e.target.files[0];
    if (!file) return;

    // Reset input so the same file could be selected again
    e.target.value = "";

    if (typeof XLSX === 'undefined') {
      alert("La librería para importar Excel no está disponible. Verifica tu conexión a internet.");
      return;
    }

    const reader = new FileReader();
    reader.onload = function (evt) {
      try {
        const data = new Uint8Array(evt.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

        if (!rows || rows.length < 2) {
          alert("El archivo Excel parece estar vacío o no tiene un formato reconocido.");
          return;
        }

        // Scan the first few rows to find the headers row
        let headerRowIndex = 0;
        for (let i = 0; i < Math.min(10, rows.length); i++) {
          if (rows[i] && rows[i].filter(cell => typeof cell === 'string' && cell.trim() !== "").length >= 2) {
            headerRowIndex = i;
            break;
          }
        }

        const headers = rows[headerRowIndex].map(h => typeof h === 'string' ? h.toLowerCase().trim() : "");

        let descIdx = -1, cantIdx = -1, priceIdx = -1, unitIdx = -1;

        headers.forEach((h, idx) => {
          if (h.includes("descrip") || h.includes("material") || h.includes("producto")) descIdx = idx;
          else if (h === "cant" || h.includes("cant.") || h.includes("cantidad")) cantIdx = idx;
          else if (h.includes("p.u") || h.includes("precio") || h.includes("unitario")) priceIdx = idx;
          else if (h.includes("und") || h.includes("unid") || h.includes("u.m")) unitIdx = idx;
        });

        // Fallbacks if exact headers are not found
        if (descIdx === -1) {
          descIdx = headers.findIndex(h => h && h.length > 5 && !h.includes("n°") && !h.includes("cód"));
          if (descIdx === -1) descIdx = 1; // Default to column B if no good header is found
        }
        if (cantIdx === -1) cantIdx = headers.findIndex(h => h && h.includes("cant"));
        if (priceIdx === -1) priceIdx = headers.findIndex(h => h && (h.includes("p.u") || h.includes("precio")));

        let importedCount = 0;

        // Clear default empty initial item if it exists
        if (state.items.length === 1 && state.items[0].desc === "" && state.items[0].priceIncIGV === 0) {
          state.items = [];
        }

        for (let i = headerRowIndex + 1; i < rows.length; i++) {
          const row = rows[i];
          if (!row || row.length === 0) continue;

          const desc = descIdx >= 0 && row[descIdx] ? String(row[descIdx]).trim() : "";
          if (!desc) continue; // Skip empty rows

          const cant = cantIdx >= 0 && row[cantIdx] !== undefined ? toNumber(row[cantIdx]) : 1;
          const price = priceIdx >= 0 && row[priceIdx] !== undefined ? toNumber(row[priceIdx]) : 0;
          const unit = unitIdx >= 0 && row[unitIdx] ? String(row[unitIdx]).trim() : "UND";

          state.items.push({
            desc: desc,
            cant: cant,
            priceIncIGV: price,
            unit: unit,
            image: null,
            brand: "", model: "", origin: "", specs: "", cost: 0, margin: 0
          });
          importedCount++;
        }

        renderItems();
        syncPreview();

        if (importedCount > 0) {
          alert(`Se importaron ${importedCount} ítems exitosamente.`);
        } else {
          alert("No se encontraron ítems válidos para importar. Revisa las columnas del Excel.");
        }

      } catch (err) {
        console.error("Error al procesar excel:", err);
        alert("Hubo un error al procesar el archivo Excel: " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  }

  function exportToExcel() {
    if (typeof XLSX === 'undefined') {
      alert("La librería para exportar Excel no está disponible. Verifica tu conexión a internet.");
      return;
    }

    // Prepare empty template data array for SheetJS
    const exportData = [
      {
        "CANTIDAD": 1,
        "UNIDAD": "UND",
        "DESCRIPCION": "Ejemplo de producto (Borra esta fila e ingresa los tuyos)",
        "PRECIO UNIT.": 100.00
      },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" },
      { "CANTIDAD": "", "UNIDAD": "", "DESCRIPCION": "", "PRECIO UNIT.": "" }
    ];

    // Generate worksheet
    const worksheet = XLSX.utils.json_to_sheet(exportData);

    // Adjust column widths automatically
    const wscols = [
      { wch: 12 }, // CANTIDAD
      { wch: 10 }, // UNIDAD
      { wch: 80 }, // DESCRIPCION
      { wch: 15 }  // PRECIO UNIT
    ];
    worksheet['!cols'] = wscols;

    // Create workbook and append sheet
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Plantilla");

    // File naming
    const filename = `Plantilla_Cotizador.xlsx`;

    // Trigger download
    XLSX.writeFile(workbook, filename);
  }

  async function wire() {
    // Check maintenance mode first
    await checkMaintenance();

    // Load companies first (AWAIT is critical so the template injects before adding items)
    await loadCompanies();

    // defaults
    $("quoteDate").value = todayISO();
    addItem({ desc: "", cant: 1, priceIncIGV: 0, unit: "UND" });

    // Company selector
    const companySelect = $("companySelect");
    if (companySelect) {
      function handleCompanyChange(e) {
        try {
          console.log("Company changed via UI:", e.target.value);
          selectCompany(e.target.value);
        } catch (err) {
          alert("Error changing company: " + err.message + "\nStack: " + err.stack);
        }
      }
      companySelect.addEventListener("change", handleCompanyChange);
      companySelect.addEventListener("input", handleCompanyChange);
    }

    // form changes sync
    document.querySelectorAll("#quoteForm input, #quoteForm select, #quoteForm textarea")
      .forEach(el => el.addEventListener("input", syncPreview));

    // RUC autocomplete
    const rucInput = $("clientDoc");
    if (rucInput) {
      let rucTimeout;
      rucInput.addEventListener("input", (e) => {
        clearTimeout(rucTimeout);
        const ruc = e.target.value.trim();

        // Only trigger if it looks like a complete RUC (11 digits)
        if (ruc.length === 11 && /^\d{11}$/.test(ruc)) {
          rucTimeout = setTimeout(() => {
            fetchRUCData(ruc);
          }, 500); // Wait 500ms after user stops typing
        }
      });
    }

    $("btnAddItem").addEventListener("click", () => addItem());

    // Excel import events
    const btnImportExcel = $("btnImportExcel");
    const excelUpload = $("excelUpload");
    if (btnImportExcel && excelUpload) {
      btnImportExcel.addEventListener("click", () => excelUpload.click());
      excelUpload.addEventListener("change", handleExcelImport);
    }

    const btnToggleIgv = $("btnToggleIgv");
    if (btnToggleIgv) {
      btnToggleIgv.addEventListener("click", () => {
        const modos = Object.keys(MODOS_IGV);
        setIgvMode(modos[(modos.indexOf(getIgvMode()) + 1) % modos.length]);
        syncPreview();
      });
    }

    const btnSave = $("btnSave");
    if (btnSave) btnSave.addEventListener("click", guardarDesdeBoton);

    const btnGenerate = $("btnGenerate");
    if (btnGenerate) btnGenerate.addEventListener("click", generatePDF);

    const btnExportExcel = $("btnExportExcel");
    if (btnExportExcel) btnExportExcel.addEventListener("click", exportToExcel);

    const btnReset = $("btnReset");
    if (btnReset) btnReset.addEventListener("click", resetAll);

    // Manual total input
    const manualTotalInput = $("manualTotal");
    if (manualTotalInput) {
      manualTotalInput.addEventListener("input", syncPreview);
    }

    // Direct Preview Editing
    const setupManualEdit = (elId, manualInputId) => {
      const el = $(elId);
      if (el) {
        el.addEventListener("input", (e) => {
          const rawValue = e.target.textContent;
          const cleanValue = rawValue.replace(/[^\d.,]/g, "").replace(",", ".");
          const numValue = parseFloat(cleanValue);
          if (!isNaN(numValue)) {
            const manualInput = $(manualInputId);
            if (manualInput) manualInput.value = numValue.toFixed(2);
          }
        });
        el.addEventListener("blur", syncPreview);
      }
    };

    setupManualEdit("p_total", "manualTotal");
    setupManualEdit("p_subtotal", "manualSubtotal");
    setupManualEdit("p_igv", "manualIGV");

    // History Modal Logic (SUPABASE)
    const btnHistory = $("btnHistory");
    const historyModal = $("historyModal");
    const btnCloseModal = $("btnCloseModal");
    const modalBackdrop = $("modalBackdrop");
    const historyList = $("historyList");
    const historyLoading = $("historyLoading");
    const historyEmpty = $("historyEmpty");

    const openModal = async () => {
      if (historyModal) historyModal.classList.add("is-active");
      await fetchHistory();
    };

    const closeModal = () => {
      if (historyModal) historyModal.classList.remove("is-active");
    };

    if (btnHistory) btnHistory.addEventListener("click", openModal);
    if (btnCloseModal) btnCloseModal.addEventListener("click", closeModal);
    if (modalBackdrop) modalBackdrop.addEventListener("click", closeModal);

    async function fetchHistory() {
      if (historyLoading) historyLoading.style.display = "block";
      if (historyList) historyList.innerHTML = "";
      if (historyEmpty) historyEmpty.style.display = "none";

      try {
        const quotes = await supabase('cotizaciones?order=created_at.desc');
        window.dispatchEvent(new CustomEvent("historial", { detail: quotes }));

        if (!quotes || quotes.length === 0) {
          if (historyEmpty) historyEmpty.style.display = "block";
        } else {
          renderHistoryList(quotes);
        }
      } catch (err) {
        console.error("Error loading history from Supabase:", err);
        if (historyEmpty) {
          historyEmpty.textContent = "Error al conectar con la Nube";
          historyEmpty.style.display = "block";
        }
      } finally {
        if (historyLoading) historyLoading.style.display = "none";
      }
    }

    function renderHistoryList(quotes) {
      if (!historyList) return;
      historyList.innerHTML = "";

      quotes.forEach(quote => {
        const formattedDate = new Date(quote.created_at).toLocaleString("es-PE");
        // Las cotizaciones antiguas no tienen la columna total: se toma del detalle
        const grandTotal = fmtNum(quote.total ?? quote.data?.totals?.total);
        const currency = quote.data?.conditions?.currency || "S/";
        const clientName = quote.client_name || "Cliente sin nombre";
        const quoteNo = quote.quote_no || "S/N";

        const el = document.createElement("div");
        el.className = "history-item";
        el.dataset.buscar = [quoteNo, clientName, quote.company_id, quote.data?.form?.reqNo,
          ...(quote.data?.items || []).map(i => i.desc)].join(" ").toLowerCase();
        el.innerHTML = `
          <div class="history-item__info">
            <div class="history-item__title">
              ${escapeHtml(quoteNo)} 
              <span class="pill" style="font-size: 10px; padding: 2px 6px;">${currency} ${grandTotal}</span>
            </div>
            <div class="history-item__meta">${escapeHtml(clientName)}</div>
            <div class="history-item__date">${formattedDate} · ${escapeHtml(nombreEmpresa(quote.company_id))}</div>
          </div>
          <div class="history-item__actions">
            <!-- Save ID but also pass the full data object via closure -->
            <button class="btn btn--primary btn-load-quote" data-id="${quote.id}" style="padding: 6px 12px; font-size: 12px;">Abrir</button>
            <button class="btn btn--secondary btn-dup-quote" data-id="${quote.id}" style="padding: 6px 12px; font-size: 12px;">Duplicar</button>
            <button class="btn btn--secondary btn-del-quote" data-id="${quote.id}" style="padding: 6px 8px; font-size: 12px; border-color: rgba(239, 68, 68, 0.4); color: #fca5a5;">✖</button>
          </div>
        `;

        historyList.appendChild(el);
      });

      // Bind events
      document.querySelectorAll(".btn-load-quote").forEach(btn => {
        btn.addEventListener("click", (e) => {
          const id = e.target.getAttribute("data-id");
          const quoteRow = quotes.find(q => q.id == id);
          if (quoteRow && quoteRow.data) {
            loadQuote(quoteRow.data, quoteRow.quote_no, quoteRow.company_id);
            state.quoteId = quoteRow.id;
          }
        });
      });

      // Duplicar: mismos ítems y condiciones, con número y fecha nuevos
      document.querySelectorAll(".btn-dup-quote").forEach(btn => {
        btn.addEventListener("click", (e) => {
          const quoteRow = quotes.find(q => q.id == e.target.getAttribute("data-id"));
          if (!quoteRow?.data) return;
          loadQuote(quoteRow.data, "", quoteRow.company_id);
          state.quoteId = null;
          $("quoteDate").value = todayISO();
          ["reqNo", "reqObject", "reqDeadline"].forEach(id => { $(id).value = ""; });
          state.docs = [];
          syncPreview();
          window.dispatchEvent(new Event("cotizacion-cargada"));
          window.dispatchEvent(new Event("cotizacion-nueva"));
          avisar("Copia lista: cambia el cliente y revisa los precios");
        });
      });

      document.querySelectorAll(".btn-del-quote").forEach(btn => {
        btn.addEventListener("click", async (e) => {
          if (!confirm("¿Seguro que deseas eliminar esta cotización de la Nube?")) return;
          const id = e.target.getAttribute("data-id");
          try {
            await supabase(`cotizaciones?id=eq.${id}`, { method: "DELETE" });
            if (state.quoteId == id) state.quoteId = null;
            fetchHistory(); // refresh
          } catch (err) {
            console.error("Error deleting quote from Supabase:", err);
            avisar(`No se eliminó: ${err.message}`, "error");
          }
        });
      });
    }

    function nombreEmpresa(companyId) {
      const id = idEmpresa(companyId);
      return state.companies.find(c => c.id === id)?.nombre_comercial || id;
    }

    function loadQuote(quoteData, quoteNo, companyId) {
      if (!quoteData) return;

      $("quoteNo").value = quoteNo || "";
      if (companyId) selectCompany(idEmpresa(companyId));

      const poner = (id, valor) => { if ($(id)) $(id).value = valor ?? ""; };
      if (quoteData.form) {
        CAMPOS_FORM.forEach(id => poner(id, quoteData.form[id]));
        setIgvMode(quoteData.igvMode);
        if ($("benefitsText")) $("benefitsText").innerText = quoteData.benefits || "";
      } else {
        // Formato anterior: solo guardaba cliente, RUC, validez, entrega y moneda
        CAMPOS_FORM.forEach(id => poner(id, ""));
        const c = quoteData.conditions || {};
        const t = quoteData.totals || {};
        poner("quoteDate", quoteData.date || todayISO());
        poner("clientName", quoteData.client?.name);
        poner("clientDoc", quoteData.client?.doc);
        poner("validity", c.validity || "15 días calendario");
        poner("delivery", c.delivery);
        poner("currency", c.currency || "S/");
        poner("currencyInput", c.currency || "S/");
        poner("discount", t.discount || 0);
        // El IGV y los montos escritos a mano se deducen de los totales guardados
        const base = Math.max(0, (t.subtotal || 0) - (t.discount || 0));
        poner("taxRate", 18);
        setIgvMode(base > 0 && !t.tax ? "none" : "add");
        if (t.isManual && t.total) poner("manualTotal", redondear(t.total));
      }

      state.docs = Array.isArray(quoteData.docs) ? quoteData.docs.map(d => ({ ...d })) : [];
      state.items = [];
      (quoteData.items || []).forEach(it => state.items.push({
        brand: "", model: "", origin: "", specs: "", cost: 0, margin: 0, ...it
      }));

      renderItems();
      syncPreview();
      closeModal();
      window.dispatchEvent(new Event("cotizacion-cargada"));
    }

    syncPreview();

    // Lo que usa asistente.js (catálogo, numeración, IA)
    window.Cotizador = {
      state, $, renderItems, syncPreview, toNumber, redondear, escapeHtml, fmtMoney, fmtNum, computeTotals,
      getCurrency, getIgvMode, fetchRUCData, avisar, supabase, idEmpresa, handleExcelImport
    };
    window.dispatchEvent(new Event("cotizador-listo"));
  }

  // Algunas filas antiguas guardaron la empresa completa como JSON en vez de su id
  function idEmpresa(companyId) {
    if (companyId && typeof companyId === 'object') return companyId.id;
    if (String(companyId).trim().startsWith('{')) {
      try { return JSON.parse(companyId).id; } catch (e) { /* se devuelve tal cual */ }
    }
    return companyId;
  }

  wire();
})();
