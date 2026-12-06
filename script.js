
"use strict";

/* =========================================================
   INHALE DIGITAL MAGAZINE
   Cover PDF page:
   - Right half = front cover
   - Left half  = back cover

   Interior PDF pages:
   - Each page remains a full portrait page
   ========================================================= */

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const CONFIG = {
  defaultPdf: "./magazine.pdf",

  // Resolution used to prepare the pages for the flipbook.
  renderScale: 2,

  // JPG export resolution per page.
  exportPageWidth: 1800,

  // Background and physical-paper appearance in JPG export.
  exportPadding: 150,
  pageShadowBlur: 65
};

const elements = {
  upload: document.getElementById("pdfUpload"),
  bookHost: document.getElementById("bookHost"),
  reader: document.getElementById("reader"),
  loading: document.getElementById("loadingMessage"),
  status: document.getElementById("statusMessage"),
  errorPanel: document.getElementById("errorPanel"),
  errorMessage: document.getElementById("errorMessage"),
  download: document.getElementById("downloadImage"),
  fullscreen: document.getElementById("fullscreenButton"),
  previous: document.getElementById("previousPage"),
  next: document.getElementById("nextPage"),
  pageNumber: document.getElementById("pageNumber"),
  totalPages: document.getElementById("totalPages")
};

let pageFlip = null;
let pdfDocument = null;
let pageImages = [];
let pageImageUrls = [];
let currentPageIndex = 0;
let isLoading = false;
let loadSequence = 0;


/* =========================================================
   INITIALIZATION
   ========================================================= */

document.addEventListener("DOMContentLoaded", initialize);

function initialize() {
  if (typeof pdfjsLib === "undefined") {
    showError(
      "PDF.js could not be loaded. Check your internet connection and try again."
    );
    setStatus("PDF reader library unavailable");
    hideLoading();
    return;
  }

  if (typeof St === "undefined" || !St.PageFlip) {
    showError(
      "The page-turning library could not be loaded. Check your internet connection and refresh the page."
    );
    setStatus("Flipbook library unavailable");
    hideLoading();
    return;
  }

  elements.upload.addEventListener("change", handleUpload);
  elements.previous.addEventListener("click", previousPage);
  elements.next.addEventListener("click", nextPage);
  elements.download.addEventListener("click", downloadCurrentJpg);
  elements.fullscreen.addEventListener("click", toggleFullscreen);

  // Also allow a PDF to be dropped onto the reader.
  elements.reader.addEventListener("dragover", (event) => {
    event.preventDefault();
    elements.reader.classList.add("dragging");
  });

  elements.reader.addEventListener("dragleave", () => {
    elements.reader.classList.remove("dragging");
  });

  elements.reader.addEventListener("drop", (event) => {
    event.preventDefault();
    elements.reader.classList.remove("dragging");

    const file = event.dataTransfer.files[0];

    if (file && isPdfFile(file)) {
      loadPdf(file);
    } else {
      showError("Please drop a valid PDF file.");
    }
  });

  // Load the default PDF if it exists in the repository.
  loadPdf(CONFIG.defaultPdf);
}


/* =========================================================
   USER UPLOAD
   ========================================================= */

function isPdfFile(file) {
  return (
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf")
  );
}

function handleUpload(event) {
  const file = event.target.files && event.target.files[0];

  // Reset the input so the same file can be selected again.
  event.target.value = "";

  if (!file) return;

  if (!isPdfFile(file)) {
    showError("That file does not appear to be a PDF. Please select a .pdf file.");
    return;
  }

  loadPdf(file);
}


/* =========================================================
   MAIN PDF LOADER
   ========================================================= */

async function loadPdf(source) {
  const thisLoad = ++loadSequence;

  isLoading = true;
  showLoading("Preparing your magazine…");
  clearError();
  setStatus("Loading PDF…");
  setButtonsEnabled(false);

  try {
    destroyCurrentBook();

    let loadingTask;

    if (source instanceof File) {
      setStatus("Reading uploaded PDF…");

      const buffer = await source.arrayBuffer();

      if (thisLoad !== loadSequence) return;

      // PDF.js needs a Uint8Array for locally uploaded PDFs.
      const data = new Uint8Array(buffer);

      loadingTask = pdfjsLib.getDocument({
        data,
        useSystemFonts: true
      });
    } else {
      loadingTask = pdfjsLib.getDocument({
        url: source,
        useSystemFonts: true
      });
    }

    pdfDocument = await loadingTask.promise;

    if (thisLoad !== loadSequence) return;

    if (pdfDocument.numPages < 1) {
      throw new Error("The PDF does not contain any pages.");
    }

    setStatus("Preparing cover and interior pages…");

    const images = await createMagazinePages(pdfDocument, thisLoad);

    if (thisLoad !== loadSequence) return;

    if (images.length < 2) {
      throw new Error("The PDF does not contain enough pages to create a flipbook.");
    }

    pageImages = images;
    pageImageUrls = images.map((image) => image.url);

    createFlipbook(pageImages);

    isLoading = false;
    hideLoading();
    setStatus("Magazine ready");
    setButtonsEnabled(true);
    updateControls();

  } catch (error) {
    if (thisLoad !== loadSequence) return;

    console.error("Magazine loading error:", error);

    isLoading = false;
    hideLoading();
    setButtonsEnabled(false);

    if (source === CONFIG.defaultPdf) {
      setStatus("Upload your magazine PDF to begin");
      showError(
        "The default file magazine.pdf could not be loaded. Make sure it exists in your GitHub repository, or use Upload PDF to select your magazine."
      );
    } else {
      setStatus("Unable to load PDF");
      showError(
        error && error.message
          ? error.message
          : "The uploaded PDF could not be processed. Try exporting it again as a standard PDF."
      );
    }
  }
}


/* =========================================================
   CLEAN UP PREVIOUS BOOK
   ========================================================= */

function destroyCurrentBook() {
  if (pageFlip) {
    try {
      pageFlip.destroy();
    } catch (error) {
      console.warn("Flipbook cleanup warning:", error);
    }
    pageFlip = null;
  }

  pageImageUrls.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch (error) {
      // Ignore already-revoked URLs.
    }
  });

  pageImageUrls = [];
  pageImages = [];
  currentPageIndex = 0;

  // PageFlip removes or replaces its original DOM element on destroy.
  // Recreate it so the next PDF always has a fresh target.
  elements.bookHost.innerHTML = `
    <div id="book"></div>
    <div id="loadingMessage" class="loading-message" hidden>
      <div class="loader"></div>
      <p>Preparing your magazine…</p>
    </div>
  `;

  elements.loading = document.getElementById("loadingMessage");
}


/* =========================================================
   PDF PAGE RENDERING
   ========================================================= */

async function renderPdfPage(pdf, pageNumber, scale = CONFIG.renderScale) {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { alpha: false });

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: context,
    viewport,
    background: "#ffffff"
  }).promise;

  page.cleanup();

  return canvas;
}


/* =========================================================
   COVER SPLITTING
   ========================================================= */

function cropCoverHalf(sourceCanvas, side) {
  const halfWidth = Math.floor(sourceCanvas.width / 2);

  const output = document.createElement("canvas");
  output.width = halfWidth;
  output.height = sourceCanvas.height;

  const context = output.getContext("2d", { alpha: false });

  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, output.width, output.height);

  let sourceX = 0;

  if (side === "right") {
    sourceX = sourceCanvas.width - halfWidth;
  }

  context.drawImage(
    sourceCanvas,
    sourceX,
    0,
    halfWidth,
    sourceCanvas.height,
    0,
    0,
    halfWidth,
    sourceCanvas.height
  );

  return output;
}


/* =========================================================
   CANVAS TO IMAGE URL
   ========================================================= */

function canvasToImageUrl(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not prepare a page image."));
          return;
        }

        resolve(URL.createObjectURL(blob));
      },
      "image/jpeg",
      0.94
    );
  });
}

async function canvasToPage(canvas, type, pdfPageNumber = null) {
  const url = await canvasToImageUrl(canvas);

  return {
    url,
    type,
    pdfPageNumber,
    width: canvas.width,
    height: canvas.height,
    aspectRatio: canvas.width / canvas.height
  };
}


/* =========================================================
   CREATE THE ACTUAL MAGAZINE PAGE SEQUENCE
   ========================================================= */

async function createMagazinePages(pdf, thisLoad) {
  const pages = [];

  /*
    PDF PAGE 1 IS A LANDSCAPE COVER SPREAD.

    The conventional cover layout is:
    LEFT  = back cover
    RIGHT = front cover

    We create the front cover first, then the interior pages,
    and finally the back cover.
  */

  setStatus("Splitting front and back covers…");

  const coverCanvas = await renderPdfPage(pdf, 1);

  if (thisLoad !== loadSequence) return [];

  const frontCoverCanvas = cropCoverHalf(coverCanvas, "right");
  const backCoverCanvas = cropCoverHalf(coverCanvas, "left");

  const frontCover = await canvasToPage(
    frontCoverCanvas,
    "front-cover",
    1
  );

  pages.push(frontCover);

  coverCanvas.width = 1;
  coverCanvas.height = 1;

  frontCoverCanvas.width = 1;
  frontCoverCanvas.height = 1;

  /*
    PDF PAGES 2 THROUGH THE LAST PAGE ARE INTERIOR PAGES.

    They remain full pages. We do not split them.
  */

  for (let pageNumber = 2; pageNumber <= pdf.numPages; pageNumber++) {
    if (thisLoad !== loadSequence) return [];

    setStatus(
      `Preparing interior pages ${pageNumber - 1} of ${pdf.numPages - 1}…`
    );

    const canvas = await renderPdfPage(pdf, pageNumber);

    if (thisLoad !== loadSequence) return [];

    const pageImage = await canvasToPage(
      canvas,
      "interior",
      pageNumber
    );

    pages.push(pageImage);

    canvas.width = 1;
    canvas.height = 1;
  }

  /*
    A cover-mode book works best when the number of pages is even:
    front cover + paired interior pages + back cover.

    If the interior page count is odd, insert a blank page before
    the back cover. This keeps the back cover by itself.
  */

  const interiorCount = pages.length - 1;

  if (interiorCount % 2 !== 0) {
    const blankCanvas = document.createElement("canvas");

    // Match the portrait dimensions of the other pages.
    const reference = pages[1] || pages[0];
    blankCanvas.width = reference.width;
    blankCanvas.height = reference.height;

    const blankContext = blankCanvas.getContext("2d");
    blankContext.fillStyle = "#ffffff";
    blankContext.fillRect(0, 0, blankCanvas.width, blankCanvas.height);

    pages.push(
      await canvasToPage(blankCanvas, "blank", null)
    );

    blankCanvas.width = 1;
    blankCanvas.height = 1;
  }

  const backCover = await canvasToPage(
    backCoverCanvas,
    "back-cover",
    1
  );

  pages.push(backCover);

  backCoverCanvas.width = 1;
  backCoverCanvas.height = 1;

  return pages;
}


/* =========================================================
   BUILD FLIPBOOK
   ========================================================= */

function createFlipbook(pages) {
  const bookElement = document.getElementById("book");

  if (!bookElement) {
    throw new Error("The flipbook container could not be found.");
  }

  const firstPage = pages[0];
  const pageRatio = firstPage.height / firstPage.width;

  // Use the cover's portrait ratio as the page dimensions.
  const pageWidth = 560;
  const pageHeight = Math.round(pageWidth * pageRatio);

  pageFlip = new St.PageFlip(bookElement, {
    width: pageWidth,
    height: pageHeight,

    size: "stretch",
    minWidth: 280,
    maxWidth: 1100,
    minHeight: 360,
    maxHeight: 1500,

    /*
      This is what makes the first and last pages standalone covers.
    */
    showCover: true,

    /*
      The interior should be displayed as a two-page landscape spread.
    */
    usePortrait: false,

    startPage: 0,
    drawShadow: true,
    maxShadowOpacity: 0.32,
    flippingTime: 900,
    showPageCorners: true,
    mobileScrollSupport: true,
    swipeDistance: 30,
    clickEventForward: true,
    useMouseEvents: true,
    autoSize: true
  });

  pageFlip.on("flip", (event) => {
    currentPageIndex = event.data;
    updateControls();
  });

  pageFlip.on("init", () => {
    currentPageIndex = pageFlip.getCurrentPageIndex();
    updateControls();
  });

  pageFlip.loadFromImages(pages.map((page) => page.url));

  currentPageIndex = 0;
  updateControls();
}


/* =========================================================
   PAGE NAVIGATION
   ========================================================= */

function previousPage() {
  if (!pageFlip || isLoading) return;

  pageFlip.flipPrev();
}

function nextPage() {
  if (!pageFlip || isLoading) return;

  pageFlip.flipNext();
}

function updateControls() {
  if (!pageFlip || pageImages.length === 0) {
    elements.pageNumber.textContent = "—";
    elements.totalPages.textContent = "—";
    elements.previous.disabled = true;
    elements.next.disabled = true;
    return;
  }

  currentPageIndex = pageFlip.getCurrentPageIndex();

  elements.pageNumber.textContent = String(currentPageIndex + 1);
  elements.totalPages.textContent = String(pageImages.length);

  elements.previous.disabled = currentPageIndex <= 0;
  elements.next.disabled = currentPageIndex >= pageImages.length - 1;
}


/* =========================================================
   CURRENT VISIBLE PAGE(S)
   ========================================================= */

function getVisiblePageIndexes() {
  if (!pageFlip || pageImages.length === 0) {
    return [];
  }

  const index = pageFlip.getCurrentPageIndex();
  const lastIndex = pageImages.length - 1;

  // Front cover: standalone.
  if (index === 0) {
    return [0];
  }

  // Back cover: standalone.
  if (index >= lastIndex) {
    return [lastIndex];
  }

  // Interior spread: current page and the next page.
  return [index, Math.min(index + 1, lastIndex)];
}


/* =========================================================
   JPG EXPORT — MAGAZINE MOCKUP
   ========================================================= */

async function downloadCurrentJpg() {
  if (!pageFlip || isLoading) return;

  const visibleIndexes = getVisiblePageIndexes();

  if (visibleIndexes.length === 0) return;

  elements.download.disabled = true;
  elements.download.textContent = "Preparing JPG…";

  try {
    const selectedPages = visibleIndexes.map(
      (index) => pageImages[index]
    );

    const pageBitmaps = await Promise.all(
      selectedPages.map((page) => loadImage(page.url))
    );

    const isSinglePage = pageBitmaps.length === 1;

    const targetPageWidth = CONFIG.exportPageWidth;
    const firstImage = pageBitmaps[0];

    const targetPageHeight = Math.round(
      targetPageWidth * (firstImage.naturalHeight / firstImage.naturalWidth)
    );

    const padding = CONFIG.exportPadding;
    const gutter = isSinglePage ? 0 : 0;

    const pageAreaWidth = isSinglePage
      ? targetPageWidth
      : targetPageWidth * 2 + gutter;

    const canvas = document.createElement("canvas");

    canvas.width = pageAreaWidth + padding * 2;
    canvas.height = targetPageHeight + padding * 2;

    const context = canvas.getContext("2d", { alpha: false });

    drawExportBackground(context, canvas.width, canvas.height);

    const startX = padding;
    const startY = padding;

    /*
      Draw the page shadows first, separately from the page artwork.
    */

    context.save();

    context.shadowColor = "rgba(0, 0, 0, 0.72)";
    context.shadowBlur = CONFIG.pageShadowBlur;
    context.shadowOffsetX = 0;
    context.shadowOffsetY = 25;

    context.fillStyle = "#ffffff";

    if (isSinglePage) {
      context.fillRect(
        startX,
        startY,
        targetPageWidth,
        targetPageHeight
      );
    } else {
      context.fillRect(
        startX,
        startY,
        targetPageWidth * 2,
        targetPageHeight
      );
    }

    context.restore();

    /*
      Draw the actual PDF page images.
      The cover remains a single portrait page.
    */

    if (isSinglePage) {
      drawPaperPage(
        context,
        pageBitmaps[0],
        startX,
        startY,
        targetPageWidth,
        targetPageHeight
      );
    } else {
      drawPaperPage(
        context,
        pageBitmaps[0],
        startX,
        startY,
        targetPageWidth,
        targetPageHeight
      );

      drawPaperPage(
        context,
        pageBitmaps[1],
        startX + targetPageWidth,
        startY,
        targetPageWidth,
        targetPageHeight
      );

      drawMagazineGutter(
        context,
        startX + targetPageWidth,
        startY,
        targetPageHeight
      );

      drawPageEdges(
        context,
        startX,
        startY,
        targetPageWidth,
        targetPageHeight
      );
    }

    /*
      Export the complete composition, not the PDF itself.
    */

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error("Could not create the JPG image."));
        },
        "image/jpeg",
        0.96
      );
    });

    const downloadUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");

    const pageLabel = isSinglePage
      ? (selectedPages[0].type === "front-cover" ? "front-cover" : "back-cover")
      : `spread-${currentPageIndex + 1}`;

    link.href = downloadUrl;
    link.download = `inhale-${pageLabel}.jpg`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(downloadUrl), 3000);

    canvas.width = 1;
    canvas.height = 1;

  } catch (error) {
    console.error("JPG export error:", error);
    showError(
      error.message || "The current page could not be exported as a JPG."
    );
  } finally {
    elements.download.disabled = false;
    elements.download.textContent = "↓ Download JPG";
  }
}


/* =========================================================
   EXPORT BACKGROUND
   ========================================================= */

function drawExportBackground(context, width, height) {
  const background = context.createRadialGradient(
    width / 2,
    height / 2,
    20,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.72
  );

  background.addColorStop(0, "#34332f");
  background.addColorStop(0.55, "#1e1e1c");
  background.addColorStop(1, "#0b0b0a");

  context.fillStyle = background;
  context.fillRect(0, 0, width, height);

  // Very subtle background texture.
  const vignette = context.createRadialGradient(
    width / 2,
    height / 2,
    height * 0.2,
    width / 2,
    height / 2,
    height * 0.95
  );

  vignette.addColorStop(0, "rgba(255,255,255,0.015)");
  vignette.addColorStop(1, "rgba(0,0,0,0.28)");

  context.fillStyle = vignette;
  context.fillRect(0, 0, width, height);
}


/* =========================================================
   DRAW PAPER PAGE
   ========================================================= */

function drawPaperPage(
  context,
  image,
  x,
  y,
  width,
  height
) {
  context.save();

  // White paper base.
  context.fillStyle = "#ffffff";
  context.fillRect(x, y, width, height);

  context.drawImage(
    image,
    x,
    y,
    width,
    height
  );

  // Very fine paper edge.
  context.strokeStyle = "rgba(0,0,0,0.13)";
  context.lineWidth = 2;
  context.strokeRect(
    x + 1,
    y + 1,
    width - 2,
    height - 2
  );

  context.restore();
}


/* =========================================================
   REALISTIC MAGAZINE CENTER GUTTER
   ========================================================= */

function drawMagazineGutter(
  context,
  centerX,
  topY,
  pageHeight
) {
  context.save();

  /*
    No solid black divider.

    The fold is made of several broad transparent gradients:
    - inner page shadows
    - a soft central crease
    - a narrow reflected highlight
  */

  const shadowWidth = 150;

  const leftFold = context.createLinearGradient(
    centerX - shadowWidth,
    0,
    centerX + 8,
    0
  );

  leftFold.addColorStop(0, "rgba(0,0,0,0)");
  leftFold.addColorStop(0.48, "rgba(0,0,0,0.035)");
  leftFold.addColorStop(0.78, "rgba(0,0,0,0.12)");
  leftFold.addColorStop(1, "rgba(0,0,0,0.22)");

  context.fillStyle = leftFold;
  context.fillRect(
    centerX - shadowWidth,
    topY,
    shadowWidth + 8,
    pageHeight
  );

  const rightFold = context.createLinearGradient(
    centerX - 8,
    0,
    centerX + shadowWidth,
    0
  );

  rightFold.addColorStop(0, "rgba(0,0,0,0.20)");
  rightFold.addColorStop(0.18, "rgba(0,0,0,0.10)");
  rightFold.addColorStop(0.52, "rgba(0,0,0,0.025)");
  rightFold.addColorStop(1, "rgba(0,0,0,0)");

  context.fillStyle = rightFold;
  context.fillRect(
    centerX - 8,
    topY,
    shadowWidth + 8,
    pageHeight
  );

  // Soft reflected light at the center of the fold.
  const highlight = context.createLinearGradient(
    centerX - 15,
    0,
    centerX + 15,
    0
  );

  highlight.addColorStop(0, "rgba(255,255,255,0)");
  highlight.addColorStop(0.42, "rgba(255,255,255,0.10)");
  highlight.addColorStop(0.5, "rgba(255,255,255,0.16)");
  highlight.addColorStop(0.58, "rgba(255,255,255,0.07)");
  highlight.addColorStop(1, "rgba(255,255,255,0)");

  context.fillStyle = highlight;
  context.fillRect(
    centerX - 15,
    topY,
    30,
    pageHeight
  );

  // Slightly darken the upper and lower ends of the fold.
  const topShade = context.createLinearGradient(
    0,
    topY,
    0,
    topY + 100
  );

  topShade.addColorStop(0, "rgba(0,0,0,0.08)");
  topShade.addColorStop(1, "rgba(0,0,0,0)");

  context.fillStyle = topShade;
  context.fillRect(
    centerX - 80,
    topY,
    160,
    100
  );

  const bottomShade = context.createLinearGradient(
    0,
    topY + pageHeight - 100,
    0,
    topY + pageHeight
  );

  bottomShade.addColorStop(0, "rgba(0,0,0,0)");
  bottomShade.addColorStop(1, "rgba(0,0,0,0.08)");

  context.fillStyle = bottomShade;
  context.fillRect(
    centerX - 80,
    topY + pageHeight - 100,
    160,
    100
  );

  context.restore();
}


/* =========================================================
   SUBTLE PAGE EDGES
   ========================================================= */

function drawPageEdges(
  context,
  x,
  y,
  pageWidth,
  pageHeight
) {
  context.save();

  // Slight outer edge shading for the left page.
  const leftEdge = context.createLinearGradient(
    x,
    0,
    x + 35,
    0
  );

  leftEdge.addColorStop(0, "rgba(0,0,0,0.12)");
  leftEdge.addColorStop(1, "rgba(0,0,0,0)");

  context.fillStyle = leftEdge;
  context.fillRect(x, y, 35, pageHeight);

  // Slight outer edge shading for the right page.
  const rightX = x + pageWidth * 2 - 35;

  const rightEdge = context.createLinearGradient(
    rightX,
    0,
    rightX + 35,
    0
  );

  rightEdge.addColorStop(0, "rgba(0,0,0,0)");
  rightEdge.addColorStop(1, "rgba(0,0,0,0.12)");

  context.fillStyle = rightEdge;
  context.fillRect(rightX, y, 35, pageHeight);

  context.restore();
}


/* =========================================================
   IMAGE LOADER
   ========================================================= */

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);
    image.onerror = () => reject(
      new Error("A page image could not be loaded for export.")
    );

    image.src = url;
  });
}


/* =========================================================
   FULLSCREEN
   ========================================================= */

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await elements.reader.requestFullscreen();
      elements.fullscreen.textContent = "⛶ Exit Fullscreen";
    } else {
      await document.exitFullscreen();
      elements.fullscreen.textContent = "⛶ Fullscreen";
    }
  } catch (error) {
    console.error("Fullscreen error:", error);
    showError("Fullscreen mode is not available in this browser.");
  }
}

document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement) {
    elements.fullscreen.textContent = "⛶ Fullscreen";
  }
});


/* =========================================================
   USER INTERFACE HELPERS
   ========================================================= */

function showLoading(message) {
  if (!elements.loading) return;

  elements.loading.hidden = false;

  const paragraph = elements.loading.querySelector("p");
  if (paragraph) paragraph.textContent = message;
}

function hideLoading() {
  if (elements.loading) {
    elements.loading.hidden = true;
  }
}

function setStatus(message) {
  elements.status.textContent = message;
}

function setButtonsEnabled(enabled) {
  elements.download.disabled = !enabled;
  elements.fullscreen.disabled = !enabled;

  if (!enabled) {
    elements.previous.disabled = true;
    elements.next.disabled = true;
  }
}

function showError(message) {
  elements.errorMessage.textContent = message;
  elements.errorPanel.hidden = false;
}

function clearError() {
  elements.errorPanel.hidden = true;
  elements.errorMessage.textContent = "";
}
