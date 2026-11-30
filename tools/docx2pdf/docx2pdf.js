// Conversión de documentos de Word (.docx) a PDF, 100% en el navegador.
//
// Objetivo: NO cambiar el formato de origen. Para lograrlo no reinterpretamos
// el texto (eso perdería fuente, márgenes y tamaños); en su lugar:
//   1) docx-preview renderiza el .docx como lo mostraría Word (fuente, tamaños,
//      márgenes, justificación, tamaño real de imágenes como la firma),
//   2) html2canvas "fotografía" cada página de ese render,
//   3) jsPDF arma el PDF con el tamaño físico real de la página.
//
// Nada se instala: las librerías llegan por CDN como variables globales.

(function () {
  "use strict";

  const EXTENSION = /\.docx$/i;
  const TIPO_MIME =
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const ESCALA = 3; // supermuestreo: texto e imágenes más nítidos al rasterizar

  const $ = (id) => document.getElementById(id);
  const inputDocx = $("inputDocx");
  const dropzone = $("dropzone");
  const labelDrop = $("labelDrop");
  const btnConvertir = $("btnConvertir");
  const estado = $("estado");
  const progreso = $("progreso");
  const descarga = $("descarga");
  const previa = $("previa");

  let archivoDocx = null;

  const mostrarEstado = (t) => (estado.textContent = t);
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

  // --- Verificación de que las librerías de CDN cargaron ---
  function librerias() {
    return {
      docx: window.docx,
      html2canvas: window.html2canvas,
      jsPDF: window.jspdf && window.jspdf.jsPDF,
    };
  }

  function faltantes() {
    const l = librerias();
    const falta = [];
    if (!l.docx) falta.push("docx-preview");
    if (!l.html2canvas) falta.push("html2canvas");
    if (!l.jsPDF) falta.push("jsPDF");
    return falta;
  }

  // Si al cargar la página alguna librería no está, avisamos ya (sin esperar
  // a convertir) para no mostrar un error críptico más tarde.
  window.addEventListener("load", () => {
    const falta = faltantes();
    if (falta.length) {
      mostrarEstado("❌ No se cargaron librerías: " + falta.join(", ") +
        ". Revisa tu conexión y recarga.");
    }
  });

  // --- Selección de archivo ---
  function esDocx(file) {
    return !!file && (file.type === TIPO_MIME || EXTENSION.test(file.name));
  }

  function seleccionarArchivo(file) {
    if (!esDocx(file)) {
      mostrarEstado("⚠️ Elige un archivo de Word (.docx) válido.");
      return;
    }
    archivoDocx = file;
    labelDrop.textContent = "📝 " + file.name;
    btnConvertir.disabled = false;
    descarga.hidden = true;
    previa.innerHTML = "";
    mostrarEstado("");
  }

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

  // Reemplaza "Times New Roman" (fallback que mete docx-preview cuando el estilo
  // base no declara fuente) por Arial en los elementos del documento renderizado.
  // Respeta cualquier otra fuente declarada explícitamente en el .docx.
  function aplicarFuenteFallback() {
    const nodos = previa.querySelectorAll("section.docx, section.docx *");
    nodos.forEach((n) => {
      const ff = (n.style && n.style.fontFamily) || "";
      if (!ff || /times new roman/i.test(ff) || /serif/i.test(ff)) {
        n.style.fontFamily = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
      }
    });
  }

  // --- Conversión ---
  btnConvertir.addEventListener("click", convertir);

  // docx-preview crea una <section class="docx"> por página, con su tamaño
  // físico y márgenes reales. Devolvemos esas páginas para exportarlas.
  function obtenerPaginas() {
    const secciones = previa.querySelectorAll(".docx-wrapper > section.docx");
    if (secciones.length) return Array.from(secciones);
    const wrapper = previa.querySelector(".docx-wrapper");
    return wrapper ? [wrapper] : [];
  }

  async function convertir() {
    if (!archivoDocx) return;

    const falta = faltantes();
    if (falta.length) {
      mostrarEstado("❌ No se cargaron librerías: " + falta.join(", ") + ".");
      return;
    }
    const { docx, html2canvas, jsPDF } = librerias();

    btnConvertir.disabled = true;
    descarga.hidden = true;
    progreso.hidden = false;
    progreso.value = 10;
    mostrarEstado("Leyendo documento...");

    try {
      const buffer = await archivoDocx.arrayBuffer();

      mostrarEstado("Renderizando con el formato original...");
      progreso.value = 35;

      previa.innerHTML = "";
      await docx.renderAsync(buffer, previa, null, {
        className: "docx",
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        ignoreFonts: false,
        breakPages: true,
        useBase64URL: true,
        experimental: true,
        // Word usa Calibri/Arial por defecto; docx-preview, si el estilo base no
        // declara fuente, cae a "Times New Roman". Eso cambia el ancho de cada
        // carácter y, con ello, los saltos de línea respecto al original.
        // Forzamos una sans-serif estándar como fuente por defecto.
        defaultFont: { family: "Arial", size: 22 },
      });

      // Esperamos a que fuentes e imágenes embebidas estén listas.
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await esperar(300);

      // Red de seguridad: si algún elemento del documento quedó sin fuente
      // explícita y heredó la serif por defecto, lo forzamos a Arial. No tocamos
      // los que sí declaran su propia fuente en el .docx.
      aplicarFuenteFallback();

      const paginas = obtenerPaginas();
      if (!paginas.length) {
        mostrarEstado("⚠️ No se pudo renderizar el documento.");
        return;
      }

      mostrarEstado("Generando PDF...");
      progreso.value = 60;

      // Tamaño físico real de la primera página (px CSS -> puntos PDF).
      const rect = paginas[0].getBoundingClientRect();
      const anchoPt = (rect.width * 72) / 96;
      const altoPt = (rect.height * 72) / 96;
      // jsPDF espera la orientación como "p" / "l" (no "portrait"/"landscape").
      const orientacion = anchoPt > altoPt ? "l" : "p";

      const pdf = new jsPDF(orientacion, "pt", [anchoPt, altoPt], true);

      for (let i = 0; i < paginas.length; i++) {
        const canvas = await html2canvas(paginas[i], {
          scale: ESCALA,
          useCORS: true,
          backgroundColor: "#ffffff",
          logging: false,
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
      descarga.download = nombreBase + ".pdf";
      descarga.hidden = false;

      progreso.value = 100;
      mostrarEstado("✅ Conversión completada. Revisa la vista previa abajo.");
    } catch (err) {
      console.error(err);
      mostrarEstado("❌ Error al convertir: " + (err && err.message ? err.message : err));
    } finally {
      btnConvertir.disabled = false;
      progreso.hidden = true;
    }
  }
})();
