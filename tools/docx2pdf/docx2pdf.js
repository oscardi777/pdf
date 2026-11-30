// Conversión de documentos de Word (.docx) a PDF, 100% en el navegador.
//
// A diferencia de una conversión por texto (que pierde el formato), aquí:
//   - docx-preview renderiza el .docx conservando fuente, tamaños, márgenes,
//     justificación y el tamaño original de las imágenes (p. ej. la firma),
//   - cada página renderizada se captura a imagen con html2canvas,
//   - y se compone el PDF con jsPDF usando el tamaño físico real de la página.
// En la práctica es "fotografiar" el documento ya maquetado y meterlo en PDF.
//
// No hace falta instalar nada: las librerías se cargan por CDN como globales.

// Globales expuestos por los <script> del HTML.
const docx = window.docx;
const html2canvas = window.html2canvas;
const { jsPDF } = window.jspdf;

const inputDocx = document.getElementById("inputDocx");
const dropzone = document.getElementById("dropzone");
const labelDrop = document.getElementById("labelDrop");
const btnConvertir = document.getElementById("btnConvertir");
const estado = document.getElementById("estado");
const progreso = document.getElementById("progreso");
const descarga = document.getElementById("descarga");
const render = document.getElementById("render");

const EXTENSION = /\.docx$/i;
const TIPO_MIME =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
// Factor de supermuestreo: más nitidez en texto e imágenes al rasterizar.
const ESCALA = 2;

let archivoDocx = null;

function mostrarEstado(texto) {
  estado.textContent = texto;
}

function esperar(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

// docx-preview genera una <section> por página, ya con el tamaño físico
// (A4, Carta...) y los márgenes definidos en el .docx. Devolvemos esas páginas.
function obtenerPaginas() {
  const paginas = render.querySelectorAll(".docx-wrapper > section.docx");
  return paginas.length
    ? Array.from(paginas)
    : Array.from(render.children).filter((n) => n.nodeType === 1);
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

    mostrarEstado("Renderizando con el formato original...");
    progreso.value = 35;

    // Limpiamos un render anterior y dibujamos el documento conservando estilos.
    render.innerHTML = "";
    await docx.renderAsync(buffer, render, null, {
      className: "docx",
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      useBase64URL: true,
    });

    // Esperamos a que fuentes e imágenes embebidas terminen de cargar.
    await document.fonts.ready;
    await esperar(200);

    const paginas = obtenerPaginas();
    if (!paginas.length) {
      mostrarEstado("⚠️ El documento no tiene contenido convertible.");
      return;
    }

    mostrarEstado("Generando PDF...");
    progreso.value = 60;

    // Tamaño físico real de la página, en píxeles CSS.
    const rect = paginas[0].getBoundingClientRect();
    const anchoPt = (rect.width * 72) / 96; // px (96 DPI) -> puntos PDF
    const altoPt = (rect.height * 72) / 96;
    const orientacion = anchoPt > altoPt ? "landscape" : "portrait";

    const pdf = new jsPDF({
      unit: "pt",
      format: [anchoPt, altoPt],
      orientation,
      compress: true,
    });

    for (let i = 0; i < paginas.length; i++) {
      const canvas = await html2canvas(paginas[i], {
        scale: ESCALA,
        useCORS: true,
        backgroundColor: "#ffffff",
      });
      const imgData = canvas.toDataURL("image/jpeg", 0.98);

      if (i > 0) pdf.addPage([anchoPt, altoPt], orientacion);
      pdf.addImage(imgData, "JPEG", 0, 0, anchoPt, altoPt);

      progreso.value = 60 + Math.round(((i + 1) / paginas.length) * 35);
    }

    const blob = pdf.output("blob");
    const url = URL.createObjectURL(blob);
    const nombreBase = archivoDocx.name.replace(EXTENSION, "");

    descarga.href = url;
    descarga.download = `${nombreBase}.pdf`;
    descarga.hidden = false;

    render.innerHTML = "";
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
