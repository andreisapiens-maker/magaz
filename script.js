
/* =========================================
   INHALE DIGITAL MAGAZINE
   PDF.js + StPageFlip
========================================= */

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";


/* =========================================
   ELEMENTS
========================================= */

const uploadInput = document.getElementById("pdfUpload");
const bookElement = document.getElementById("book");

const previousButton = document.getElementById("previousPage");
const nextButton = document.getElementById("nextPage");

const downloadImageButton =
  document.getElementById("downloadImage");

const fullscreenButton =
  document.getElementById("fullscreenButton");

const pageNumberElement =
  document.getElementById("pageNumber");

const totalPagesElement =
  document.getElementById("totalPages");

const loadingMessage =
  document.getElementById("loadingMessage");


/* =========================================
   GLOBAL STATE
========================================= */

let pageFlip = null;
let activePdf = null;
let pageImageUrls = [];

let currentPageCount = 0;


/* =========================================
   LOAD DEFAULT PDF
========================================= */

window.addEventListener("DOMContentLoaded", () => {
  loadPdf("./magazine.pdf").catch(() => {
    loadingMessage.textContent =
      "Upload your magazine PDF to begin.";
  });
});


/* =========================================
   UPLOAD PDF
========================================= */

uploadInput.addEventListener("change", async (event) => {
  const file = event.target.files[0];

  if (!file) return;

  if (file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")) {
    alert("Please select a PDF file.");
    return;
  }

  try {
    await loadPdf(file);
  } catch (error) {
    console.error(error);
    alert("Unable to open this PDF. Please check the file.");
  }

  // Allows uploading the same file again.
  uploadInput.value = "";
});


/* =========================================
   MAIN PDF LOADER
========================================= */

async function loadPdf(source) {

  loadingMessage.textContent =
    "Preparing your magazine...";

  downloadImageButton.disabled = true;
  previousButton.disabled = true;
  nextButton.disabled = true;

  // Destroy old flipbook.
  if (pageFlip) {
    pageFlip.destroy();
    pageFlip = null;
  }

  // Release old image URLs.
  pageImageUrls.forEach(url => URL.revokeObjectURL(url));
  pageImageUrls = [];

  bookElement.innerHTML = "";

  // Load the PDF.
  let loadingTask;

  if (source instanceof File) {
    const fileBuffer = await source.arrayBuffer();

    loadingTask = pdfjsLib.getDocument({
      data: fileBuffer
    });
  } else {
    loadingTask = pdfjsLib.getDocument(source);
  }

  activePdf = await loadingTask.promise;

  currentPageCount = activePdf.numPages;

  totalPagesElement.textContent = currentPageCount;

  // Render PDF pages for the interactive flipbook.
  const images = [];

  for (let pageIndex = 1;
       pageIndex <= currentPageCount;
       pageIndex++) {

    loadingMessage.textContent =
      `Rendering page ${pageIndex} of ${currentPageCount}...`;

    const page = await activePdf.getPage(pageIndex);

    const originalViewport = page.getViewport({ scale: 1 });

    // Interactive rendering quality.
    // This is separate from the high-resolution JPG export.
    const renderScale = Math.min(
      2,
      1800 / originalViewport.width
    );

    const viewport = page.getViewport({
      scale: renderScale
    });

    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");

    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);

    await page.render({
      canvasContext: context,
      viewport: viewport
    }).promise;

    const blob = await new Promise(resolve => {
      canvas.toBlob(resolve, "image/jpeg", 0.94);
    });

    if (!blob) {
      throw new Error("Could not render a PDF page.");
    }

    const imageUrl = URL.createObjectURL(blob);

    pageImageUrls.push(imageUrl);
    images.push(imageUrl);

    // Release the temporary canvas memory.
    canvas.width = 0;
    canvas.height = 0;
  }

  // Use the first page's aspect ratio for the book dimensions.
  const firstPage = await activePdf.getPage(1);
  const firstViewport = firstPage.getViewport({ scale: 1 });

  const pageWidth = 650;
  const pageHeight = Math.round(
    pageWidth * firstViewport.height / firstViewport.width
  );

  // Create the flipbook.
  pageFlip = new St.PageFlip(bookElement, {

    width: pageWidth,
    height: pageHeight,

    size: "stretch",
    minWidth: 280,
    maxWidth: 1200,
    minHeight: 350,
    maxHeight: 1600,

    // IMPORTANT:
    // This makes page 0 a standalone front cover.
    // The next view becomes a two-page spread.
    showCover: true,

    // Keep the two-page book layout on desktop.
    usePortrait: false,

    startPage: 0,
    drawShadow: true,
    maxShadowOpacity: 0.65,
    flippingTime: 900,

    showPageCorners: true,
    mobileScrollSupport: true,
    swipeDistance: 30,
    clickEventForward: true

  });

  pageFlip.loadFromImages(images);

  // Update controls when a page is turned.
  pageFlip.on("flip", updatePageControls);

  updatePageControls();

  downloadImageButton.disabled = false;

  loadingMessage.textContent = "";

  previousButton.disabled = true;
  nextButton.disabled = currentPageCount <= 1;
}


/* =========================================
   PAGE CONTROLS
========================================= */

function updatePageControls() {

  if (!pageFlip) return;

  const currentIndex = pageFlip.getCurrentPageIndex();

  // Convert zero-based flipbook index to PDF page number.
  pageNumberElement.textContent = currentIndex + 1;

  previousButton.disabled = currentIndex <= 0;

  nextButton.disabled =
    currentIndex >= currentPageCount - 1;
}


previousButton.addEventListener("click", () => {
  if (pageFlip) {
    pageFlip.flipPrev();
  }
});


nextButton.addEventListener("click", () => {
  if (pageFlip) {
    pageFlip.flipNext();
  }
});


/* =========================================
   FULLSCREEN
========================================= */

fullscreenButton.addEventListener("click", async () => {

  const reader = document.querySelector(".reader");

  try {
    if (!document.fullscreenElement) {
      await reader.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (error) {
    console.error("Fullscreen error:", error);
  }

});


/* =========================================
   HIGH-QUALITY JPG EXPORT
========================================= */

downloadImageButton.addEventListener("click", async () => {

  if (!activePdf || !pageFlip) return;

  downloadImageButton.disabled = true;
  downloadImageButton.textContent = "Preparing JPG...";

  try {

    const currentIndex = pageFlip.getCurrentPageIndex();

    /*
      With showCover: true:

      Index 0 = Front cover only
      Index 1 = First two-page spread
      Index 2 = Next two-page spread
      ...
      Final index = Back cover only

      PDF.js uses page numbers starting at 1.
    */

    let pdfPageNumbers = [];

    if (currentIndex === 0) {

      // Front cover only.
      pdfPageNumbers = [1];

    } else if (currentIndex === currentPageCount - 1) {

      // Back cover only.
      pdfPageNumbers = [currentPageCount];

    } else {

      // Open two-page spread.
      pdfPageNumbers = [
        currentIndex + 1,
        currentIndex + 2
      ];

      // Avoid going beyond the PDF.
      pdfPageNumbers = pdfPageNumbers.filter(
        number => number <= currentPageCount
      );

    }

    const renderedPages = [];

    // Render original PDF pages at high resolution.
    for (const pageNumber of pdfPageNumbers) {

      const page = await activePdf.getPage(pageNumber);

      const baseViewport = page.getViewport({ scale: 1 });

      // Target approximately 1800 pixels per page in width.
      // The PDF itself is rendered directly, not enlarged from
      // the lower-resolution flipbook image.
      const exportScale = 1800 / baseViewport.width;

      const viewport = page.getViewport({
        scale: exportScale
      });

      const canvas = document.createElement("canvas");
      const context = canvas.getContext("2d");

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      await page.render({
        canvasContext: context,
        viewport: viewport
      }).promise;

      renderedPages.push(canvas);
    }

    // Build the final JPG composition.
    const padding = 150;
    const gutter = renderedPages.length === 2 ? 28 : 0;

    const pageWidth = renderedPages[0].width;
    const pageHeight = renderedPages[0].height;

    const outputWidth =
      padding * 2 +
      pageWidth * renderedPages.length +
      gutter;

    const outputHeight = padding * 2 + pageHeight;

    const outputCanvas = document.createElement("canvas");

    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;

    const ctx = outputCanvas.getContext("2d");

    // Dark editorial background.
    ctx.fillStyle = "#171714";
    ctx.fillRect(0, 0, outputWidth, outputHeight);

    // Soft ambient background lighting.
    const gradient = ctx.createRadialGradient(
      outputWidth / 2,
      outputHeight / 2,
      100,
      outputWidth / 2,
      outputHeight / 2,
      outputWidth * 0.65
    );

    gradient.addColorStop(0, "#302d25");
    gradient.addColorStop(1, "#11110f");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, outputWidth, outputHeight);

    // Draw the page(s) with realistic paper shadows.
    renderedPages.forEach((pageCanvas, index) => {

      const x = padding + index * (pageWidth + gutter);
      const y = padding;

      // Outer shadow.
      ctx.save();

      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = 65;
      ctx.shadowOffsetX = 12;
      ctx.shadowOffsetY = 25;

      ctx.fillStyle = "#f7f3e9";
      ctx.fillRect(x, y, pageWidth, pageHeight);

      ctx.restore();

      // Actual PDF page.
      ctx.drawImage(
        pageCanvas,
        x,
        y,
        pageWidth,
        pageHeight
      );

      // Fine paper edge.
      ctx.strokeStyle = "rgba(0,0,0,0.16)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, pageWidth, pageHeight);

    });

    // Add a subtle center gutter for an open spread.
    if (renderedPages.length === 2) {

      const gutterX = padding + pageWidth;

      const gutterGradient = ctx.createLinearGradient(
        gutterX,
        0,
        gutterX + gutter,
        0
      );

      gutterGradient.addColorStop(0, "rgba(0,0,0,0.28)");
      gutterGradient.addColorStop(0.5, "rgba(0,0,0,0.04)");
      gutterGradient.addColorStop(1, "rgba(0,0,0,0.28)");

      ctx.fillStyle = gutterGradient;

      ctx.fillRect(
        gutterX,
        padding,
        gutter,
        pageHeight
      );

    }

    // Export as high-quality JPEG.
    const jpgBlob = await new Promise(resolve => {
      outputCanvas.toBlob(
        resolve,
        "image/jpeg",
        0.97
      );
    });

    if (!jpgBlob) {
      throw new Error("JPG export failed.");
    }

    const downloadUrl = URL.createObjectURL(jpgBlob);

    const downloadLink = document.createElement("a");

    downloadLink.href = downloadUrl;

    downloadLink.download =
      `INHALE-page-${currentIndex + 1}.jpg`;

    document.body.appendChild(downloadLink);
    downloadLink.click();
    downloadLink.remove();

    setTimeout(() => {
      URL.revokeObjectURL(downloadUrl);
    }, 10000);

    // Release temporary export canvases.
    renderedPages.forEach(canvas => {
      canvas.width = 0;
      canvas.height = 0;
    });

    outputCanvas.width = 0;
    outputCanvas.height = 0;

  } catch (error) {

    console.error("JPG export error:", error);

    alert(
      "Unable to export this spread. The PDF may be too large for the available browser memory."
    );

  } finally {

    downloadImageButton.disabled = false;
    downloadImageButton.textContent = "Download JPG";

  }

});
