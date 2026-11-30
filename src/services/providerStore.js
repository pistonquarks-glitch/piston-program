// Registro de proveedores y sus productos/precios en un mismo Excel.
// Hoja "Proveedores" + hoja "Productos". Compatible con el puente (Node CJS).
const fs = require('fs');
const path = require('path');

const XLSX = require('../../vendor/xlsx');

function norm(s) { return String(s || '').trim(); }

class ProviderStore {
  constructor(file) {
    this.file = file || path.join(process.env.DATA_DIR || path.join(__dirname, '..', '..', 'data', 'bridge'), 'proveedores.xlsx');
  }

  read() {
    try {
      if (!fs.existsSync(this.file)) return { providers: [], products: [] };
      const wb = XLSX.readFile(this.file);
      const providers = wb.Sheets['Proveedores'] ? XLSX.utils.sheet_to_json(wb.Sheets['Proveedores'], { defval: '' }) : [];
      const products = wb.Sheets['Productos'] ? XLSX.utils.sheet_to_json(wb.Sheets['Productos'], { defval: '' }) : [];
      return { providers, products };
    } catch (e) {
      return { providers: [], products: [] };
    }
  }

  write(providers, products) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(providers.length ? providers : [{ Empresa: '', Contacto: '', WhatsApp: '', Correo: '', País: '', Rubro: '', Transporte: '', DetalleTransporte: '', Fecha: '' }]), 'Proveedores');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(products.length ? products : [{ Empresa: '', Producto: '', Descripcion: '', Precio: '', Moneda: '', PrecioAnterior: '', Descuento: '', TransporteIncluido: '', Observaciones: '', Fecha: '' }]), 'Productos');
    XLSX.writeFile(wb, this.file);
  }

  upsertProvider(data) {
    const { providers, products } = this.read();
    const key = norm(data.empresa || data.nombre || data.whatsapp || data.correo).toLowerCase();
    let row = providers.find(p => norm(p.Empresa || p.empresa).toLowerCase() === key || norm(p.WhatsApp || p.whatsapp) === norm(data.whatsapp));
    const rec = {
      Empresa: norm(data.empresa || data.nombre),
      Contacto: norm(data.contacto),
      WhatsApp: norm(data.whatsapp),
      Correo: norm(data.correo),
      País: norm(data.pais),
      Rubro: norm(data.rubro),
      Transporte: norm(data.transporte),
      DetalleTransporte: norm(data.detalleTransporte || data.detalle_transporte),
      Fecha: new Date().toISOString()
    };
    if (row) Object.assign(row, rec); else providers.push(rec);
    this.write(providers, products);
    return rec;
  }

  addProducts(empresa, items) {
    if (!Array.isArray(items) || !items.length) return [];
    const { providers, products } = this.read();
    const added = [];
    for (const it of items) {
      const rec = {
        Empresa: norm(empresa || it.empresa),
        Producto: norm(it.producto || it.nombre),
        Descripcion: norm(it.descripcion),
        Precio: norm(it.precio),
        Moneda: norm(it.moneda || 'PEN'),
        PrecioAnterior: norm(it.precioAnterior || it.precio_anterior || ''),
        Descuento: norm(it.descuento || ''),
        TransporteIncluido: norm(it.transporteIncluido || it.transporte_incluido || ''),
        Observaciones: norm(it.observaciones || ''),
        Fecha: new Date().toISOString()
      };
      products.push(rec); added.push(rec);
    }
    this.write(providers, products);
    return added;
  }

  summary() {
    const { providers, products } = this.read();
    return { file: this.file, providers: providers.length, products: products.length };
  }
}

module.exports = ProviderStore;
