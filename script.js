
pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const upload = document.getElementById("pdfUpload");
const statusText = document.getElementById("status");
const bookHost = document.querySelector(".book-container");

const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const pageNumber = document.getElementById("pageNumber");
const fullscreenBtn = document.getElementById("fullscreenBtn");
const downloadBtn = document.getElementById("downloadBtn");

let pageFlip = null;
let totalPages = 0;
let currentPdfUrl = null;

const PAGE_WIDTH = 420;
const PAGE_HEIGHT = 594;

// Upload PDF
upload.addEventListener("change", async (event) => {
  const file = event.target.files[0];

  if (!file) return;

  if (file.type !== "application/pdf") {
    statusText.textContent = "Please select a valid PDF.";
    return;
  }

  if (file.size > 100 * 1024 * 1024) {
    statusText.textContent = "PDF is too large. Maximum size is 100 MB.";
    return;
  }

  try {
    await loadPdf(file);
  } catch (error) {
    console.error(error);
    statusText.textContent = "Unable to load PDF. Please try another file.";
  }
});

async function loadPdf(source) {

  statusText.textContent = "Preparing your magazine...";
  prevBtn.disabled = true;
  nextBtn.disabled = true;
  downloadBtn.disabled = true;

  if (pageFlip) {
    pageFlip.destroy();
    pageFlip = null;
  }

  bookHost.innerHTML = '<div id="book"></div>';

  if (currentPdfUrl) {
    URL.revokeObjectURL(currentPdfUrl);
    currentPdfUrl = null;
  }

  let pdfData;

  if (source instanceof File) {
    currentPdfUrl = URL.createObjectURL(source);
    pdfData = await source.arrayBuffer();

    downloadBtn.onclick = () => {
      const link = document.createElement("a");
      link.href = currentPdfUrl;
      link.download = source.name;
      link.click();
    };

  } else {
    pdfData = source;
    downloadBtn.onclick = () => {
      window.open(source, "_blank");
    };
  }

  downloadBtn.disabled = false;

  const pdf = await pdfjsLib.getDocument({
    data: pdfData,
    isEvalSupported: false
  }).promise;

  totalPages = pdf.numPages;

  const images = [];

  // Render PDF pages
  for (let i = 1; i <= totalPages; i++) {

    statusText.textContent =
      `Rendering magazine... ${i} / ${totalPages}`;

    const page = await pdf.getPage(i);

    const originalViewport = page.getViewport({ scale: 1 });

    const scale = Math.min(
      PAGE_WIDTH / originalViewport.width,
      PAGE_HEIGHT / originalViewport.height
    );

    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = PAGE_WIDTH * 1.5;
    canvas.height = PAGE_HEIGHT * 1.5;

    const context = canvas.getContext("2d");

    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);

    const renderScale = Math.min(
      canvas.width / viewport.width,
      canvas.height / viewport.height
    );

    const renderViewport = page.getViewport({
      scale: scale * renderScale
    });

    const offsetX = (canvas.width - renderViewport.width) / 2;
    const offsetY = (canvas.height - renderViewport.height) / 2;

    await page.render({
      canvasContext: context,
      viewport: renderViewport,
      transform: [1, 0, 0, 1, offsetX, offsetY]
    }).promise;

    images.push(canvas.toDataURL("image/jpeg", 0.88));

    canvas.width = 0;
    canvas.height = 0;

    page.cleanup();
  }

  pdf.cleanup();

  // Initialize page flip
  const bookElement = document.getElementById("book");

  pageFlip = new St.PageFlip(bookElement, {
    width: PAGE_WIDTH,
    height: PAGE_HEIGHT,

    size: "stretch",

    minWidth: 280,
    maxWidth: 850,

    minHeight: 350,
    maxHeight: 1200,

    showCover: true,
    usePortrait: true,

    drawShadow: true,
    maxShadowOpacity: 0.5,

    flippingTime: 900,

    mobileScrollSupport: false,
    autoSize: true,
    startPage: 0
  });

  pageFlip.on("flip", () => {
    updateControls();
  });

  pageFlip.loadFromImages(images);

  statusText.textContent =
    "Your magazine is ready. Enjoy reading!";

  prevBtn.disabled = false;
  nextBtn.disabled = false;

  updateControls();
}

// Navigation
prevBtn.addEventListener("click", () => {
  if (pageFlip) pageFlip.flipPrev();
});

nextBtn.addEventListener("click", () => {
  if (pageFlip) pageFlip.flipNext();
});

function updateControls() {
  if (!pageFlip) return;

  const current = pageFlip.getCurrentPageIndex() + 1;

  pageNumber.textContent =
    `Page ${current} / ${totalPages}`;

  prevBtn.disabled = current <= 1;
  nextBtn.disabled = current >= totalPages;
}

// Fullscreen
fullscreenBtn.addEventListener("click", async () => {
  const reader = document.querySelector(".reader");

  try {
    if (!document.fullscreenElement) {
      await reader.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (error) {
    console.error("Fullscreen unavailable:", error);
  }
});

// Automatically load published magazine.pdf if present
async function loadPublishedMagazine() {
  try {
    const response = await fetch("./magazine.pdf");

    if (!response.ok) return;

    const pdfData = await response.arrayBuffer();

    await loadPdf(pdfData);

  } catch (error) {
    console.log("No published magazine.pdf found.");
  }
}

loadPublishedMagazine();
