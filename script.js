
/* =========================================
   INHALE DIGITAL MAGAZINE
   PDF.js + StPageFlip
========================================= */

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";


/* =========================================
   HTML ELEMENTS
========================================= */

const uploadInput = document.getElementById("pdfUpload");
const bookHost = document.getElementById("bookHost");

const previousButton = document.getElementById("previousPage");
const nextButton = document.getElementById("nextPage");

const downloadImageButton = document.getElementById("downloadImage");
const fullscreenButton = document.getElementById("fullscreenButton");

const pageNumberElement = document.getElementById("pageNumber");
const totalPagesElement = document.getElementById("totalPages");

const loadingMessage = document.getElementById("loadingMessage");


/* =========================================
   CHECK REQUIRED HTML ELEMENTS
========================================= */

const requiredElements = {
  uploadInput,
  bookHost,
  previousButton,
  nextButton,
  downloadImageButton,
  fullscreenButton,
  pageNumberElement,
  totalPagesElement,
  loadingMessage
};

for (const [name, element] of Object.entries(requiredElements)) {
  if (!element) {
    throw new Error("Missing HTML element: " + name);
  }
}


/* =========================================
   GLOBAL STATE
========================================= */

let pageFlip = null;
let activePdf = null;
let pageImageUrls = [];
let currentPageCount = 0;
let isLoading = false;


/* =========================================
   INITIALIZE WEBSITE
========================================= */

window.addEventListener("DOMContentLoaded", () => {
  loadPdf("./magazine.pdf").catch(error => {
    console.warn("Default magazine could not be loaded:", error);

    loadingMessage.textContent =
      "Upload your magazine PDF to begin.";
  });
});


/* =========================================
   UPLOAD A PDF
========================================= */

uploadInput.addEventListener("change", async event => {
  const file = event.target.files[0];

  if (!file) return;

  const isPdf =
    file.type === "application/pdf" ||
    file.name.toLowerCase().endsWith(".pdf");

  if (!isPdf) {
    alert("Please upload a PDF file.");
    uploadInput.value = "";
    return;
  }

  try {
    await loadPdf(file);
  } catch (error) {
    console.error("PDF upload failed:", error);

    loadingMessage.textContent =
      "The PDF could not be loaded. Check the file and try again.";

    alert(
      "Unable to load this PDF. Please check the browser console for details."
    );
  }

  uploadInput.value = "";
});


/* =========================================
   CLEAN UP PREVIOUS FLIPBOOK
========================================= */

async function clearPreviousBook() {

  if (pageFlip) {
    try {
      pageFlip.destroy();
    } catch (error) {
      console.warn("Flipbook cleanup:", error);
    }

    pageFlip = null;
  }

  // Recreate the inner book element.
  // This avoids reusing an element removed by destroy().
  bookHost.innerHTML = '<div id="book"></div>';

  // Release previous rendered page images.
  pageImageUrls.forEach(url => {
    URL.revokeObjectURL(url);
  });

  pageImageUrls = [];

  // Close the previous PDF document.
  if (activePdf) {
    try {
      await activePdf.destroy();
    } catch (error) {
      console.warn("PDF cleanup:", error);
    }

    activePdf = null;
  }

  currentPageCount = 0;

  pageNumberElement.textContent = "0";
  totalPagesElement.textContent = "0";

  previousButton.disabled = true;
  nextButton.disabled = true;
  downloadImageButton.disabled = true;
}


/* =========================================
   LOAD PDF
========================================= */

async function loadPdf(source) {

  if (isLoading) {
    return;
  }

  isLoading = true;

  loadingMessage.textContent = "Preparing magazine...";

  await clearPreviousBook();

  try {

    let loadingTask;

    if (source instanceof File) {

      const buffer = await source.arrayBuffer();

      loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer)
      });

    } else {

      loadingTask = pdfjsLib.getDocument(source);

    }

    activePdf = await loadingTask.promise;

    currentPageCount = activePdf.numPages;

    if (currentPageCount < 1) {
      throw new Error("The PDF contains no pages.");
    }

    totalPagesElement.textContent = currentPageCount;

    const images = [];

    /*
      Render each page for the flipbook.

      These are display images only.
      JPG export below renders directly from the original PDF.
    */

    for (
      let pageNumber = 1;
      pageNumber <= currentPageCount;
      pageNumber++
    ) {

      loadingMessage.textContent =
        `Preparing page ${pageNumber} of ${currentPageCount}...`;

      const page = await activePdf.getPage(pageNumber);

      const originalViewport = page.getViewport({
        scale: 1
      });

      // Display rendering quality.
      const displayScale = Math.min(
        1.6,
        1500 / originalViewport.width
      );

      const viewport = page.getViewport({
        scale: displayScale
      });

      const canvas = document.createElement("canvas");

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      const context = canvas.getContext("2d", {
        alpha: false
      });

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: context,
        viewport: viewport
      }).promise;

      const blob = await new Promise(resolve => {
        canvas.toBlob(
          resolve,
          "image/jpeg",
          0.93
        );
      });

      if (!blob) {
        throw new Error(
          "Could not create image for page " + pageNumber
        );
      }

      const imageUrl = URL.createObjectURL(blob);

      pageImageUrls.push(imageUrl);
      images.push(imageUrl);

      // Release the temporary canvas memory.
      canvas.width = 0;
      canvas.height = 0;

      page.cleanup();
    }

    /*
      Determine the book's page dimensions from the PDF.
    */

    const firstPage = await activePdf.getPage(1);

    const firstViewport = firstPage.getViewport({
      scale: 1
    });

    const pageWidth = 550;

    const pageHeight = Math.round(
      pageWidth *
      firstViewport.height /
      firstViewport.width
    );

    /*
      Initialize StPageFlip.

      showCover: true makes the front cover standalone.
      The following pages open as a two-page book spread.
    */

    const bookElement = document.getElementById("book");

    pageFlip = new St.PageFlip(bookElement, {

      width: pageWidth,
      height: pageHeight,

      size: "stretch",

      minWidth: 280,
      maxWidth: 1100,

      minHeight: 350,
      maxHeight: 1500,

      showCover: true,

      usePortrait: false,

      startPage: 0,

      drawShadow: true,
      maxShadowOpacity: 0.65,

      flippingTime: 850,

      showPageCorners: true,
      mobileScrollSupport: true,

      swipeDistance: 30,
      clickEventForward: true

    });

    pageFlip.on("flip", updatePageControls);

    pageFlip.on("init", updatePageControls);

    pageFlip.loadFromImages(images);

    updatePageControls();

    downloadImageButton.disabled = false;

    loadingMessage.textContent = "";

  } catch (error) {

    console.error("Error while preparing PDF:", error);

    await clearPreviousBook();

    throw error;

  } finally {

    isLoading = false;

  }
}


/* =========================================
   PAGE COUNTER AND NAVIGATION
========================================= */

function updatePageControls() {

  if (!pageFlip || currentPageCount === 0) {
    return;
  }

  const currentIndex = pageFlip.getCurrentPageIndex();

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

  if (!activePdf || !pageFlip || isLoading) {
    return;
  }

  downloadImageButton.disabled = true;
  downloadImageButton.textContent = "Preparing JPG...";

  let renderedPages = [];
  let outputCanvas = null;

  try {

    const currentIndex = pageFlip.getCurrentPageIndex();

    /*
      PDF page numbers are 1-based.

      Flipbook index 0:
      Front cover only.

      Intermediate indices:
      Two-page spread.

      Last index:
      Back cover only.
    */

    let pdfPageNumbers;

    if (currentIndex === 0) {

      pdfPageNumbers = [1];

    } else if (currentIndex === currentPageCount - 1) {

      pdfPageNumbers = [currentPageCount];

    } else {

      pdfPageNumbers = [
        currentIndex + 1,
        currentIndex + 2
      ].filter(number => number <= currentPageCount);

    }

    /*
      Render the selected PDF pages at high resolution.

      This uses the original PDF, not the smaller images
      used by the flipbook.
    */

    for (const pageNumber of pdfPageNumbers) {

      const page = await activePdf.getPage(pageNumber);

      const baseViewport = page.getViewport({
        scale: 1
      });

      // Aim for 2,400 pixels wide per page.
      // Also avoid extreme canvas dimensions.
      const exportScale = Math.min(
        4,
        2400 / baseViewport.width,
        7000 / baseViewport.height
      );

      const viewport = page.getViewport({
        scale: exportScale
      });

      const canvas = document.createElement("canvas");

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);

      const context = canvas.getContext("2d", {
        alpha: false
      });

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({
        canvasContext: context,
        viewport: viewport
      }).promise;

      renderedPages.push(canvas);
    }

    /*
      Build a magazine-style JPG composition.
    */

    const padding = 140;
    const gutter = renderedPages.length === 2 ? 26 : 0;

    const totalPagesWidth = renderedPages.reduce(
      (sum, canvas) => sum + canvas.width,
      0
    );

    const pageHeight = Math.max(
      ...renderedPages.map(canvas => canvas.height)
    );

    const outputWidth =
      padding * 2 +
      totalPagesWidth +
      gutter;

    const outputHeight =
      padding * 2 +
      pageHeight;

    outputCanvas = document.createElement("canvas");

    outputCanvas.width = outputWidth;
    outputCanvas.height = outputHeight;

    const ctx = outputCanvas.getContext("2d", {
      alpha: false
    });

    /*
      Dark editorial background.
    */

    ctx.fillStyle = "#171714";

    ctx.fillRect(
      0,
      0,
      outputWidth,
      outputHeight
    );

    const backgroundGradient = ctx.createRadialGradient(
      outputWidth / 2,
      outputHeight / 2,
      100,
      outputWidth / 2,
      outputHeight / 2,
      outputWidth * 0.65
    );

    backgroundGradient.addColorStop(0, "#302d25");
    backgroundGradient.addColorStop(1, "#11110f");

    ctx.fillStyle = backgroundGradient;

    ctx.fillRect(
      0,
      0,
      outputWidth,
      outputHeight
    );

    /*
      Draw page shadows and actual PDF pages.
    */

    let x = padding;

    renderedPages.forEach((pageCanvas, index) => {

      const y =
        padding +
        (pageHeight - pageCanvas.height) / 2;

      ctx.save();

      ctx.shadowColor = "rgba(0,0,0,0.75)";
      ctx.shadowBlur = 55;
      ctx.shadowOffsetX = 12;
      ctx.shadowOffsetY = 24;

      ctx.fillStyle = "#f7f3e9";

      ctx.fillRect(
        x,
        y,
        pageCanvas.width,
        pageCanvas.height
      );

      ctx.restore();

      ctx.drawImage(
        pageCanvas,
        x,
        y
      );

      ctx.strokeStyle = "rgba(0,0,0,0.18)";
      ctx.lineWidth = 2;

      ctx.strokeRect(
        x,
        y,
        pageCanvas.width,
        pageCanvas.height
      );

      x += pageCanvas.width;

      if (index === 0 && renderedPages.length === 2) {
        x += gutter;
      }

    });

    /*
      Add a subtle central gutter for a two-page spread.
    */

    if (renderedPages.length === 2) {

      const firstPageWidth = renderedPages[0].width;
      const gutterX = padding + firstPageWidth;

      const gutterGradient = ctx.createLinearGradient(
        gutterX,
        0,
        gutterX + gutter,
        0
      );

      gutterGradient.addColorStop(
        0,
        "rgba(0,0,0,0.28)"
      );

      gutterGradient.addColorStop(
        0.5,
        "rgba(0,0,0,0.03)"
      );

      gutterGradient.addColorStop(
        1,
        "rgba(0,0,0,0.28)"
      );

      ctx.fillStyle = gutterGradient;

      ctx.fillRect(
        gutterX,
        padding,
        gutter,
        pageHeight
      );

    }

    /*
      Convert to JPEG.
    */

    const jpgBlob = await new Promise(resolve => {

      outputCanvas.toBlob(
        resolve,
        "image/jpeg",
        0.97
      );

    });

    if (!jpgBlob) {
      throw new Error("The JPG image could not be generated.");
    }

    const downloadUrl = URL.createObjectURL(jpgBlob);

    const link = document.createElement("a");

    link.href = downloadUrl;

    link.download =
      `INHALE-page-${currentIndex + 1}.jpg`;

    document.body.appendChild(link);

    link.click();

    link.remove();

    setTimeout(() => {
      URL.revokeObjectURL(downloadUrl);
    }, 10000);

  } catch (error) {

    console.error("JPG export failed:", error);

    alert(
      "JPG export failed. The PDF may be too large for your browser's available memory."
    );

  } finally {

    /*
      Release temporary canvas memory.
    */

    renderedPages.forEach(canvas => {
      canvas.width = 0;
      canvas.height = 0;
    });

    if (outputCanvas) {
      outputCanvas.width = 0;
      outputCanvas.height = 0;
    }

    downloadImageButton.disabled = false;
    downloadImageButton.textContent = "Download JPG";

  }

});
