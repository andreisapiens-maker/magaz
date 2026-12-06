"use strict";

/*
  INHALE DIGITAL MAGAZINE
  PDF.js + StPageFlip

  PDF layout:
  PDF page 1 = landscape cover spread
    - left half  = back cover
    - right half = front cover

  PDF pages 2 onward = interior pages
*/


// --------------------------------------------------
// CONFIGURATION
// --------------------------------------------------

const CONFIG = {
  pageWidth: 550,
  pageHeight: 780,

  renderWidth: 1100,
  renderHeight: 1560,

  imageQuality: 0.90,

  pdfWorker:
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",

  flipSettings: {
    width: 550,
    height: 780,

    size: "stretch",

    minWidth: 280,
    maxWidth: 550,

    minHeight: 400,
    maxHeight: 780,

    drawShadow: true,
    flippingTime: 900,

    usePortrait: true,
    showCover: true,

    autoSize: false,
    maxShadowOpacity: 0.55,

    mobileScrollSupport: false,
    swipeDistance: 30
  }
};


// --------------------------------------------------
// DOM ELEMENTS
// --------------------------------------------------

const elements = {
  upload: document.getElementById("pdfUpload"),

  book: document.getElementById("book"),
  stage: document.getElementById("readerStage"),

  previous: document.getElementById("previousButton"),
  next: document.getElementById("nextButton"),

  download: document.getElementById("downloadJpg"),
  fullscreen: document.getElementById("fullscreenButton"),

  counter: document.getElementById("pageCounter"),

  status: document.getElementById("statusText"),
  indicator: document.getElementById("statusIndicator"),

  loading: document.getElementById("loadingOverlay"),
  loadingText: document.getElementById("loadingText"),

  error: document.getElementById("errorMessage")
};


// --------------------------------------------------
// APPLICATION STATE
// --------------------------------------------------

let pageFlip = null;

let pageImages = [];

let magazineLoaded = false;

let currentPdfName = "";


// --------------------------------------------------
// PDF.JS INITIALIZATION
// --------------------------------------------------

function initializePdfJs() {
  if (!window.pdfjsLib) {
    throw new Error(
      "PDF.js did not load. Check your internet connection and reload the website."
    );
  }

  pdfjsLib.GlobalWorkerOptions.workerSrc = CONFIG.pdfWorker;
}


// --------------------------------------------------
// UI HELPERS
// --------------------------------------------------

function setStatus(message, state = "normal") {
  elements.status.textContent = message;

  elements.indicator.className = "status-indicator";

  if (state === "ready") {
    elements.indicator.classList.add("ready");
  }

  if (state === "loading") {
    elements.indicator.classList.add("loading");
  }
}


function showLoading(message) {
  elements.loadingText.textContent = message;
  elements.loading.classList.add("visible");
}


function hideLoading() {
  elements.loading.classList.remove("visible");
}


function showError(message) {
  elements.error.textContent = message;
  elements.error.classList.add("visible");
}


function clearError() {
  elements.error.textContent = "";
  elements.error.classList.remove("visible");
}


function setControlsEnabled(enabled) {
  elements.previous.disabled = !enabled;
  elements.next.disabled = !enabled;
  elements.download.disabled = !enabled;
  elements.fullscreen.disabled = !enabled;
}


// --------------------------------------------------
// CANVAS HELPERS
// --------------------------------------------------

function createPageCanvas() {
  const canvas = document.createElement("canvas");

  canvas.width = CONFIG.renderWidth;
  canvas.height = CONFIG.renderHeight;

  return canvas;
}


function canvasToJpeg(canvas) {
  return canvas.toDataURL(
    "image/jpeg",
    CONFIG.imageQuality
  );
}


/*
  Draw a source canvas into a portrait page.

  crop:
    "left"  = use left half
    "right" = use right half
    null    = use the entire source page

  This keeps the page aspect ratio consistent.
*/

function drawIntoPortraitPage(sourceCanvas, crop = null) {
  const output = createPageCanvas();

  const context = output.getContext("2d");

  context.fillStyle = "#f5f2ec";
  context.fillRect(0, 0, output.width, output.height);

  let sx = 0;
  let sy = 0;
  let sw = sourceCanvas.width;
  let sh = sourceCanvas.height;

  if (crop === "left") {
    sw = sourceCanvas.width / 2;
  }

  if (crop === "right") {
    sw = sourceCanvas.width / 2;
    sx = sourceCanvas.width / 2;
  }

  const ratio = Math.min(
    output.width / sw,
    output.height / sh
  );

  const drawWidth = sw * ratio;
  const drawHeight = sh * ratio;

  const dx = (output.width - drawWidth) / 2;
  const dy = (output.height - drawHeight) / 2;

  context.drawImage(
    sourceCanvas,
    sx,
    sy,
    sw,
    sh,
    dx,
    dy,
    drawWidth,
    drawHeight
  );

  return output;
}


// --------------------------------------------------
// PDF PAGE RENDERING
// --------------------------------------------------

async function renderPdfPage(pdf, pageNumber) {
  const pdfPage = await pdf.getPage(pageNumber);

  /*
    Render the PDF page at a high resolution.
    The scale is based on the desired output width.
  */

  const initialViewport = pdfPage.getViewport({
    scale: 1
  });

  const scale = CONFIG.renderWidth / initialViewport.width;

  const viewport = pdfPage.getViewport({
    scale
  });

  const canvas = document.createElement("canvas");

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const context = canvas.getContext("2d", {
    alpha: false
  });

  context.fillStyle = "#ffffff";

  context.fillRect(
    0,
    0,
    canvas.width,
    canvas.height
  );

  await pdfPage.render({
    canvasContext: context,
    viewport,
    background: "#ffffff"
  }).promise;

  return canvas;
}


// --------------------------------------------------
// BUILD MAGAZINE PAGE IMAGES
// --------------------------------------------------

async function createMagazinePages(pdf) {
  const images = [];

  const totalPdfPages = pdf.numPages;

  if (totalPdfPages < 1) {
    throw new Error("The selected PDF does not contain any pages.");
  }

  // ----------------------------------------------
  // FIRST PDF PAGE: COVER SPREAD
  // ----------------------------------------------

  showLoading("Rendering the front and back covers...");

  const coverSource = await renderPdfPage(pdf, 1);

  /*
    IMPORTANT:
    The original PDF's first page is a landscape spread.

    Right side = front cover.
    Left side  = back cover.

    We store the front cover first because it is the
    first page the reader should see.
  */

  const frontCover = drawIntoPortraitPage(
    coverSource,
    "right"
  );

  const backCover = drawIntoPortraitPage(
    coverSource,
    "left"
  );

  const frontCoverImage = canvasToJpeg(frontCover);
  const backCoverImage = canvasToJpeg(backCover);

  images.push(frontCoverImage);


  // ----------------------------------------------
  // INTERIOR PDF PAGES
  // ----------------------------------------------

  for (let pageNumber = 2; pageNumber <= totalPdfPages; pageNumber++) {
    showLoading(
      `Rendering interior page ${pageNumber - 1} of ${totalPdfPages - 1}...`
    );

    const sourceCanvas = await renderPdfPage(
      pdf,
      pageNumber
    );

    const portraitPage = drawIntoPortraitPage(
      sourceCanvas
    );

    images.push(
      canvasToJpeg(portraitPage)
    );

    // Give the browser a moment to update the interface.
    await new Promise(resolve => setTimeout(resolve, 0));
  }


  // ----------------------------------------------
  // MAKE INTERIOR PAGE COUNT EVEN
  // ----------------------------------------------

  /*
    The page sequence needs:

      0 = Front cover
      1 = Interior left
      2 = Interior right
      3 = Interior left
      4 = Interior right
      ...
      Last = Back cover

    We insert a blank interior page if needed so
    the back cover remains a standalone final page.
  */

  const interiorCount = images.length - 1;

  if (interiorCount % 2 !== 0) {
    const blankCanvas = createPageCanvas();

    const blankContext = blankCanvas.getContext("2d");

    blankContext.fillStyle = "#f5f2ec";

    blankContext.fillRect(
      0,
      0,
      blankCanvas.width,
      blankCanvas.height
    );

    images.push(
      canvasToJpeg(blankCanvas)
    );
  }


  // ----------------------------------------------
  // BACK COVER IS ALWAYS LAST
  // ----------------------------------------------

  images.push(backCoverImage);

  return images;
}


// --------------------------------------------------
// PAGE FLIP INITIALIZATION
// --------------------------------------------------

function destroyFlipbook() {
  if (pageFlip) {
    try {
      pageFlip.destroy();
    } catch (error) {
      console.warn("Could not destroy previous flipbook:", error);
    }

    pageFlip = null;
  }

  elements.book.innerHTML = "";
}


function initializeFlipbook(images) {
  if (!window.St || !window.St.PageFlip) {
    throw new Error(
      "StPageFlip did not load. Check your internet connection and reload the website."
    );
  }

  destroyFlipbook();

  pageImages = images;

  pageFlip = new St.PageFlip(
    elements.book,
    CONFIG.flipSettings
  );

  /*
    loadFromImages uses the rendered JPEG images.
    PDF.js is no longer needed after this point.
  */

  pageFlip.loadFromImages(pageImages);

  pageFlip.on("flip", () => {
    updateReaderControls();
  });

  pageFlip.on("changeOrientation", () => {
    updateReaderControls();
  });

  pageFlip.on("init", () => {
    updateReaderControls();
  });

  magazineLoaded = true;

  setControlsEnabled(true);

  updateReaderControls();
}


// --------------------------------------------------
// PAGE COUNTER AND NAVIGATION
// --------------------------------------------------

function updateReaderControls() {
  if (!pageFlip || !magazineLoaded) {
    return;
  }

  const currentIndex = pageFlip.getCurrentPageIndex();

  const totalPages = pageFlip.getPageCount();

  const lastIndex = totalPages - 1;

  elements.previous.disabled = currentIndex <= 0;

  elements.next.disabled = currentIndex >= lastIndex;

  /*
    This counter reports the current PDF-derived
    page index, not the number of visible sheets.
  */

  elements.counter.textContent =
    `Page ${currentIndex + 1} of ${totalPages}`;
}


function goToPreviousPage() {
  if (!pageFlip) return;

  pageFlip.flipPrev();

  setTimeout(updateReaderControls, 950);
}


function goToNextPage() {
  if (!pageFlip) return;

  pageFlip.flipNext();

  setTimeout(updateReaderControls, 950);
}


// --------------------------------------------------
// LOAD PDF
// --------------------------------------------------

async function loadMagazine(file) {
  clearError();

  if (!file) return;

  if (file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")) {
    showError("Please select a valid PDF file.");
    return;
  }

  if (file.size === 0) {
    showError("The selected PDF file is empty.");
    return;
  }

  if (!window.pdfjsLib) {
    showError(
      "PDF.js is unavailable. Check your internet connection and reload the page."
    );
    return;
  }

  try {
    magazineLoaded = false;

    setControlsEnabled(false);

    destroyFlipbook();

    pageImages = [];

    currentPdfName = file.name;

    setStatus("Loading PDF...", "loading");

    showLoading("Opening your PDF...");

    initializePdfJs();

    const fileBuffer = await file.arrayBuffer();

    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(fileBuffer)
    });

    const pdf = await loadingTask.promise;

    if (pdf.numPages < 1) {
      throw new Error("This PDF contains no readable pages.");
    }

    const images = await createMagazinePages(pdf);

    showLoading("Preparing the page-turning experience...");

    initializeFlipbook(images);

    hideLoading();

    setStatus(
      `Loaded: ${currentPdfName}`,
      "ready"
    );

    elements.counter.textContent =
      `Page 1 of ${pageImages.length}`;

  } catch (error) {
    console.error("Magazine loading error:", error);

    destroyFlipbook();

    magazineLoaded = false;

    setControlsEnabled(false);

    hideLoading();

    setStatus("Unable to load magazine.");

    showError(
      error && error.message
        ? error.message
        : "An unexpected error occurred while loading the PDF."
    );
  }
}


// --------------------------------------------------
// JPG EXPORT
// --------------------------------------------------

function loadImageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();

    image.onload = () => resolve(image);

    image.onerror = () => {
      reject(new Error("Could not load a magazine page for export."));
    };

    image.src = dataUrl;
  });
}


function drawPageShadow(context, x, y, width, height) {
  context.save();

  context.shadowColor = "rgba(0,0,0,0.55)";
  context.shadowBlur = 35;
  context.shadowOffsetX = 0;
  context.shadowOffsetY = 16;

  context.fillStyle = "#ffffff";

  context.fillRect(
    x,
    y,
    width,
    height
  );

  context.restore();
}


function drawMockupBackground(context, width, height) {
  const background = context.createRadialGradient(
    width / 2,
    height / 2,
    50,
    width / 2,
    height / 2,
    width * 0.7
  );

  background.addColorStop(0, "#393633");
  background.addColorStop(0.55, "#242220");
  background.addColorStop(1, "#111111");

  context.fillStyle = background;

  context.fillRect(
    0,
    0,
    width,
    height
  );
}


function drawSinglePage(context, image, x, y, width, height) {
  drawPageShadow(
    context,
    x,
    y,
    width,
    height
  );

  context.drawImage(
    image,
    x,
    y,
    width,
    height
  );

  // Subtle outer edge.
  context.save();

  context.strokeStyle = "rgba(0,0,0,0.22)";
  context.lineWidth = 2;

  context.strokeRect(
    x,
    y,
    width,
    height
  );

  context.restore();
}


function drawTwoPageSpread(
  context,
  leftImage,
  rightImage,
  x,
  y,
  pageWidth,
  pageHeight
) {
  const gutter = 34;

  const leftX = x;
  const rightX = x + pageWidth + gutter;

  drawPageShadow(
    context,
    leftX,
    y,
    pageWidth,
    pageHeight
  );

  drawPageShadow(
    context,
    rightX,
    y,
    pageWidth,
    pageHeight
  );

  // Left page.
  context.drawImage(
    leftImage,
    leftX,
    y,
    pageWidth,
    pageHeight
  );

  // Right page.
  context.drawImage(
    rightImage,
    rightX,
    y,
    pageWidth,
    pageHeight
  );


  // ----------------------------------------------
  // SOFT CENTER FOLD
  // ----------------------------------------------

  const foldX = x + pageWidth;

  /*
    The fold is made from several transparent
    gradients. It should look like a natural
    center gutter rather than a black stripe.
  */

  const leftFold = context.createLinearGradient(
    foldX - 18,
    0,
    foldX + 3,
    0
  );

  leftFold.addColorStop(0, "rgba(0,0,0,0)");
  leftFold.addColorStop(0.65, "rgba(0,0,0,0.12)");
  leftFold.addColorStop(1, "rgba(0,0,0,0.20)");

  context.fillStyle = leftFold;

  context.fillRect(
    foldX - 18,
    y,
    21,
    pageHeight
  );


  const rightFold = context.createLinearGradient(
    foldX - 3,
    0,
    foldX + 18,
    0
  );

  rightFold.addColorStop(0, "rgba(0,0,0,0.18)");
  rightFold.addColorStop(0.45, "rgba(0,0,0,0.08)");
  rightFold.addColorStop(1, "rgba(0,0,0,0)");

  context.fillStyle = rightFold;

  context.fillRect(
    foldX - 3,
    y,
    21,
    pageHeight
  );


  // Fine highlight at the center crease.
  const highlight = context.createLinearGradient(
    foldX - 2,
    0,
    foldX + 3,
    0
  );

  highlight.addColorStop(0, "rgba(255,255,255,0)");
  highlight.addColorStop(0.5, "rgba(255,255,255,0.22)");
  highlight.addColorStop(1, "rgba(255,255,255,0)");

  context.fillStyle = highlight;

  context.fillRect(
    foldX - 2,
    y,
    5,
    pageHeight
  );


  // Small page-edge definition.
  context.save();

  context.strokeStyle = "rgba(0,0,0,0.18)";
  context.lineWidth = 2;

  context.strokeRect(
    leftX,
    y,
    pageWidth,
    pageHeight
  );

  context.strokeRect(
    rightX,
    y,
    pageWidth,
    pageHeight
  );

  context.restore();
}


async function exportCurrentView() {
  if (!pageFlip || !pageImages.length) {
    return;
  }

  try {
    elements.download.disabled = true;

    const currentIndex = pageFlip.getCurrentPageIndex();

    const lastIndex = pageImages.length - 1;

    const orientation = pageFlip.getOrientation();

    const pageWidth = 650;
    const pageHeight = 920;

    const gutter = 34;
    const padding = 170;

    const isFrontCover = currentIndex === 0;
    const isBackCover = currentIndex === lastIndex;

    let isSpread =
      !isFrontCover &&
      !isBackCover &&
      orientation === "landscape";

    let leftIndex = currentIndex;
    let rightIndex = currentIndex + 1;

    /*
      With showCover enabled, interior spreads begin
      at odd-numbered indexes: 1-2, 3-4, 5-6, etc.

      This also protects the export if the reported
      current index is an even interior index.
    */

    if (isSpread && leftIndex % 2 === 0) {
      leftIndex -= 1;
      rightIndex = leftIndex + 1;
    }

    leftIndex = Math.max(0, leftIndex);
    rightIndex = Math.min(lastIndex, rightIndex);

    const outputWidth = isSpread
      ? padding * 2 + pageWidth * 2 + gutter
      : padding * 2 + pageWidth;

    const outputHeight = padding * 2 + pageHeight;

    const canvas = document.createElement("canvas");

    canvas.width = outputWidth;
    canvas.height = outputHeight;

    const context = canvas.getContext("2d");

    drawMockupBackground(
      context,
      canvas.width,
      canvas.height
    );

    const y = padding;

    if (isSpread) {
      const leftImage = await loadImageFromDataUrl(
        pageImages[leftIndex]
      );

      const rightImage = await loadImageFromDataUrl(
        pageImages[rightIndex]
      );

      const spreadWidth = pageWidth * 2 + gutter;

      const x = (canvas.width - spreadWidth) / 2;

      drawTwoPageSpread(
        context,
        leftImage,
        rightImage,
        x,
        y,
        pageWidth,
        pageHeight
      );

    } else {
      const image = await loadImageFromDataUrl(
        pageImages[currentIndex]
      );

      const x = (canvas.width - pageWidth) / 2;

      drawSinglePage(
        context,
        image,
        x,
        y,
        pageWidth,
        pageHeight
      );
    }


    // --------------------------------------------
    // DOWNLOAD
    // --------------------------------------------

    canvas.toBlob(blob => {
      if (!blob) {
        showError("The JPG export could not be created.");
        elements.download.disabled = false;
        return;
      }

      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;

      link.download =
        `INHALE-page-${currentIndex + 1}.jpg`;

      document.body.appendChild(link);

      link.click();

      link.remove();

      URL.revokeObjectURL(url);

      elements.download.disabled = false;

    }, "image/jpeg", 0.94);

  } catch (error) {
    console.error("JPG export error:", error);

    showError(
      error.message || "Unable to export the current view."
    );

    elements.download.disabled = false;
  }
}


// --------------------------------------------------
// FULLSCREEN
// --------------------------------------------------

async function toggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await elements.stage.requestFullscreen();

      elements.fullscreen.textContent = "Exit Fullscreen";

    } else {
      await document.exitFullscreen();

      elements.fullscreen.textContent = "Fullscreen";
    }

  } catch (error) {
    console.error("Fullscreen error:", error);

    showError("Fullscreen mode is not available in this browser.");
  }
}


document.addEventListener("fullscreenchange", () => {
  elements.fullscreen.textContent =
    document.fullscreenElement
      ? "Exit Fullscreen"
      : "Fullscreen";
});


// --------------------------------------------------
// EVENT LISTENERS
// --------------------------------------------------

elements.upload.addEventListener("change", async event => {
  const file = event.target.files?.[0];

  if (file) {
    await loadMagazine(file);
  }

  // Allow selecting the same PDF again.
  event.target.value = "";
});


elements.previous.addEventListener(
  "click",
  goToPreviousPage
);


elements.next.addEventListener(
  "click",
  goToNextPage
);


elements.download.addEventListener(
  "click",
  exportCurrentView
);


elements.fullscreen.addEventListener(
  "click",
  toggleFullscreen
);


// Keyboard navigation.
document.addEventListener("keydown", event => {
  if (!pageFlip) return;

  if (event.key === "ArrowLeft") {
    goToPreviousPage();
  }

  if (event.key === "ArrowRight") {
    goToNextPage();
  }
});


// --------------------------------------------------
// INITIAL STATE
// --------------------------------------------------

setControlsEnabled(false);

setStatus("Choose a PDF to begin reading.");

elements.counter.textContent = "No magazine loaded";

console.log("INHALE Digital Magazine Reader initialized.");
