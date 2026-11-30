// Conversión de documentos de Word (.docx) a PDF, 100% en el navegador.
//   - Mammoth convierte el .docx a HTML (texto, encabezados, listas, imágenes),
//   - html2pdf renderiza ese HTML y lo exporta como PDF.
// No hace falta instalar nada: ambas librerías se cargan por CDN como globales.

// mammoth y html2pdf se exponen como globales desde los <script> del HTML.
const mammoth = window.mammoth;
const html2pdf = window.html2pdf;

const inputDocx = document.getElementById("inputDocx");
const dropzone = document.getElementById("dropzone");
const labelDrop = document.getElementById("labelDrop");
const btnConvertir = document.getElementById("btnConvertir");
const estado = document.getElementById("estado");
const progreso = document.getElementById("progreso");
const descarga = document.getElementById("descarga");

const EXTENSION = /\.docx$/i;
const TIPO_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

let archivoDocx = null;

function mostrarEstado(texto) {
  estado.textContent = texto;
}

function esDocx(file) {
  if (!file) return false;
  return file.type === TIPO_MIME || EXTENSION.test(file.name);
}

function seleccionarArchivo(file) {
  if (!esDocx(file)) {
    mostrarEstado("⚠️ Elige un archivo de Word (.docx) válido.");
    return;
  }
  archivoDocx = file;
  labelDrop.textContent = `📝 ${file.name}`;
  btnConvertir.disabled = false;
  descarga.hidden = true;
  mostrarEstado("");
}

// --- Entrada de archivo: clic y arrastrar ---
inputDocx.addEventListener("change", (e) => seleccionarArchivo(e.target.files[0]));

["dragenter", "dragover"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.add("activo");
  })
);
["dragleave", "drop"].forEach((ev) =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault();
    dropzone.classList.remove("activo");
  })
);
dropzone.addEventListener("drop", (e) => {
  seleccionarArchivo(e.dataTransfer.files[0]);
});

// --- Conversión ---
btnConvertir.addEventListener("click", convertir);

// Envuelve el HTML de Mammoth con estilos básicos pensados para impresión,
// de modo que el PDF resultante sea legible sobre fondo blanco.
function construirDocumento(html) {
  const cont = document.createElement("div");
  cont.style.cssText = [
    "width: 794px", // ~ A4 a 96 DPI
    "padding: 48px",
    "background: #ffffff",
    "color: #111111",
    "font-family: 'Segoe UI', Calibri, Arial, sans-serif",
    "font-size: 12pt",
    "line-height: 1.5",
  ].join(";");
  cont.innerHTML = html;

  // Que las imágenes no se desborden del ancho de página.
  cont.querySelectorAll("img").forEach((img) => {
    img.style.maxWidth = "100%";
    img.style.height = "auto";
  });

  return cont;
}

async function convertir() {
  if (!archivoDocx) return;

  btnConvertir.disabled = true;
  descarga.hidden = true;
  progreso.hidden = false;
  progreso.value = 10;
  mostrarEstado("Leyendo documento...");

  try {
    const buffer = await archivoDocx.arrayBuffer();

    mostrarEstado("Convirtiendo contenido...");
    progreso.value = 40;
    const resultado = await mammoth.convertToHtml({ arrayBuffer: buffer });

    if (!resultado.value || !resultado.value.trim()) {
      mostrarEstado("⚠️ El documento no tiene contenido convertible.");
      return;
    }

    const documento = construirDocumento(resultado.value);

    mostrarEstado("Generando PDF...");
    progreso.value = 70;

    const nombreBase = archivoDocx.name.replace(EXTENSION, "");
    const opciones = {
      margin: 0,
      filename: `${nombreBase}.pdf`,
      image: { type: "jpeg", quality: 0.95 },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: "#ffffff" },
      jsPDF: { unit: "pt", format: "a4", orientation: "portrait" },
      pagebreak: { mode: ["avoid-all", "css", "legacy"] },
    };

    // Obtenemos el PDF como Blob para ofrecer un enlace de descarga propio,
    // en coherencia con el resto de utilidades del sitio.
    const blob = await html2pdf().set(opciones).from(documento).outputPdf("blob");
    const url = URL.createObjectURL(blob);

    descarga.href = url;
    descarga.download = `${nombreBase}.pdf`;
    descarga.hidden = false;

    progreso.value = 100;
    mostrarEstado("✅ Conversión completada.");
  } catch (err) {
    console.error(err);
    mostrarEstado("❌ Error al convertir el documento. Revisa la consola.");
  } finally {
    btnConvertir.disabled = false;
    progreso.hidden = true;
  }
}
