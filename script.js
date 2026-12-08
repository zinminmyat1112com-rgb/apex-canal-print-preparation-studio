
"use strict";

const splitControl = document.getElementById("splitControl");
const splitSlider = document.getElementById("splitSlider");
const splitValue = document.getElementById("splitValue");
const fileInput = document.getElementById("fileInput");
const fileInfo = document.getElementById("fileInfo");
const pageGrid = document.getElementById("pageGrid");
const totalCount = document.getElementById("totalCount");
const blankCount = document.getElementById("blankCount");
const processBtn = document.getElementById("processBtn");
const exportBtn = document.getElementById("exportBtn");
const uploadBox = document.getElementById("uploadBox");

let selectedFiles = [];
let processedPages = [];
let splitPosition = 50;
let blankCounter = 0;

const IMAGE_EXTENSIONS = /\.(jpe?g|png|webp|avif|bmp|tif|tiff)$/i;
const PDF_EXT = /\.pdf$/i;
const ARCHIVE_EXT = /\.(zip|cbz)$/i;

function naturalSort(a, b) {
    return a.localeCompare(b, undefined, {
        numeric: true,
        sensitivity: "base"
    });
}

function isImageFile(file) {
    return (file.type && file.type.startsWith("image/")) ||
        IMAGE_EXTENSIONS.test(file.name);
}

function readAsDataURL(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(
            reader.error || new Error("ဖိုင်ကို ဖတ်၍မရပါ။")
        );
        reader.readAsDataURL(blob);
    });
}

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(
            new Error("ဤပုံအမျိုးအစားကို Browser က မပံ့ပိုးပါ။")
        );
        img.src = src;
    });
}

function canvasToBlob(canvas, type = "image/png") {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            blob => blob
                ? resolve(blob)
                : reject(new Error("ပုံပြောင်းလဲရာတွင် အမှားဖြစ်နေသည်။")),
            type
        );
    });
}

function cropPage(img, sx, sy, sw, sh) {
    const canvas = document.createElement("canvas");
    canvas.width = sw;
    canvas.height = sh;

    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;

    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

    return canvas;
}

async function makePageFromCanvas(canvas, details = {}) {
    const blob = await canvasToBlob(canvas, "image/png");

    return {
        type: "image",
        sourceType: details.sourceType || "single",
        side: details.side || null,
        name: details.name || "စာမျက်နှာ",
        blob,
        dataUrl: await readAsDataURL(blob),
        width: canvas.width,
        height: canvas.height,
        sourceImage: details.sourceImage || null,
        sourceDataUrl: details.sourceDataUrl || null,
        sourceWidth: details.sourceWidth || canvas.width,
        sourceHeight: details.sourceHeight || canvas.height
    };
}

function createBlankCanvas(width, height) {
    const canvas = document.createElement("canvas");

    canvas.width = Math.max(1, Math.round(width));
    canvas.height = Math.max(1, Math.round(height));

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    return canvas;
}

async function createBlankPage(width, height) {
    const canvas = createBlankCanvas(
        width || 1200,
        height || 1750
    );

    const blob = await canvasToBlob(canvas, "image/png");

    return {
        type: "blank",
        sourceType: "blank",
        name: "စာမျက်နှာအလွတ်",
        blob,
        dataUrl: await readAsDataURL(blob),
        width: canvas.width,
        height: canvas.height
    };
}

function updateFileInfo() {
    fileInfo.textContent = selectedFiles.length
        ? `${selectedFiles.length} ဖိုင် ရွေးချယ်ထားသည်: ${selectedFiles.map(f => f.name).join(", ")}`
        : "ဖိုင်ရွေးချယ်ထားခြင်း မရှိသေးပါ";
}

fileInput.addEventListener("change", () => {
    selectedFiles = Array.from(fileInput.files || []);
    updateFileInfo();
});

["dragenter", "dragover"].forEach(eventName => {
    uploadBox.addEventListener(eventName, event => {
        event.preventDefault();
        uploadBox.classList.add("drag-over");
    });
});

["dragleave", "drop"].forEach(eventName => {
    uploadBox.addEventListener(eventName, event => {
        event.preventDefault();
        uploadBox.classList.remove("drag-over");
    });
});

uploadBox.addEventListener("drop", event => {
    const files = Array.from(event.dataTransfer.files || []);

    if (files.length) {
        selectedFiles = files;
        updateFileInfo();
    }
});

splitSlider.addEventListener("input", async () => {
    splitPosition = Number(splitSlider.value);
    splitValue.textContent = `${splitPosition}%`;

    await rebuildExistingSplits();
});

async function addImageFile(file) {
    const dataUrl = await readAsDataURL(file);
    const img = await loadImage(dataUrl);

    await appendDecodedImage(img, {
        name: file.name,
        originalBlob: file,
        originalDataUrl: dataUrl
    });
}

async function appendDecodedImage(img, meta) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const detectionMode = document.getElementById("dualDetection").value;

    const isSpread =
        detectionMode === "auto" && width / height >= 1.35;

    if (isSpread) {

        // စာမျက်နှာနှစ်ဖက်ပါပုံ မတိုင်မီ စာမျက်နှာအရေအတွက် စုံဂဏန်းဖြစ်စေရန်
        if (processedPages.length % 2 === 1) {
            const blank = await createBlankPage(
                Math.floor(width / 2),
                height
            );

            blank.autoInserted = true;
            processedPages.push(blank);
        }

        await appendSpread(img, meta, splitPosition);

        splitControl.hidden = false;

    } else {

        let blob = meta.originalBlob;
        let dataUrl = meta.originalDataUrl;

        // တစ်မျက်နှာတည်းရှိသော ပုံများ၏ မူရင်းဖိုင်ကို ထိန်းသိမ်းထားရန်
        if (!blob) {
            const canvas = document.createElement("canvas");

            canvas.width = width;
            canvas.height = height;

            canvas.getContext("2d").drawImage(img, 0, 0);

            blob = await canvasToBlob(canvas, "image/png");
            dataUrl = await readAsDataURL(blob);
        }

        processedPages.push({
            type: "image",
            sourceType: "single",
            name: meta.name || "စာမျက်နှာ",
            blob,
            dataUrl,
            width,
            height,
            sourceImage: img,
            sourceWidth: width,
            sourceHeight: height
        });
    }
}

async function appendSpread(img, meta, position) {
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const leftWidth = Math.max(
        1,
        Math.floor(width * position / 100)
    );

    const rightWidth = Math.max(1, width - leftWidth);

    const rightCanvas = cropPage(
        img,
        leftWidth,
        0,
        rightWidth,
        height
    );

    const leftCanvas = cropPage(
        img,
        0,
        0,
        leftWidth,
        height
    );

    const direction = document.getElementById("readingDirection").value;

    const right = await makePageFromCanvas(rightCanvas, {
        sourceType: "spread",
        side: "right",
        name: `${meta.name} - Right`,
        sourceImage: img,
        sourceDataUrl: meta.originalDataUrl || null,
        sourceWidth: width,
        sourceHeight: height
    });

    const left = await makePageFromCanvas(leftCanvas, {
        sourceType: "spread",
        side: "left",
        name: `${meta.name} - Left`,
        sourceImage: img,
        sourceDataUrl: meta.originalDataUrl || null,
        sourceWidth: width,
        sourceHeight: height
    });

    if (direction === "rtl") {
        processedPages.push(right, left);
    } else {
        processedPages.push(left, right);
    }
}

async function processPdf(file) {
    if (!window.pdfjsLib) {
        throw new Error(
            "PDF ဖတ်ရှုသည့် Library မတင်နိုင်ပါ။ Internet Connection ကို စစ်ဆေးပါ။"
        );
    }

    pdfjsLib.GlobalWorkerOptions.workerSrc =
        "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

    const bytes = new Uint8Array(await file.arrayBuffer());

    const pdf = await pdfjsLib.getDocument({
        data: bytes
    }).promise;

    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo++) {
        const pdfPage = await pdf.getPage(pageNo);

        const viewport = pdfPage.getViewport({
            scale: 2
        });

        const canvas = document.createElement("canvas");

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);

        await pdfPage.render({
            canvasContext: canvas.getContext("2d"),
            viewport
        }).promise;

        const blob = await canvasToBlob(canvas, "image/png");
        const dataUrl = await readAsDataURL(blob);
        const img = await loadImage(dataUrl);

        await appendDecodedImage(img, {
            name: `${file.name} - ${String(pageNo).padStart(3, "0")}`,
            originalBlob: blob,
            originalDataUrl: dataUrl
        });
    }
}

async function processArchive(file) {
    if (typeof JSZip === "undefined") {
        throw new Error(
            "ZIP ဖိုင်ဖတ်ရှုသည့် Library မတင်နိုင်ပါ။ Internet Connection ကို စစ်ဆေးပါ။"
        );
    }

    const zip = await JSZip.loadAsync(file);

    const entries = Object.values(zip.files)
        .filter(entry => !entry.dir && IMAGE_EXTENSIONS.test(entry.name))
        .sort((a, b) => naturalSort(a.name, b.name));

    for (const entry of entries) {
        const blob = await entry.async("blob");
        const dataUrl = await readAsDataURL(blob);
        const img = await loadImage(dataUrl);

        await appendDecodedImage(img, {
            name: entry.name.split("/").pop(),
            originalBlob: blob,
            originalDataUrl: dataUrl
        });
    }
}

processBtn.addEventListener("click", async () => {
    if (!selectedFiles.length) {
        alert("ကျေးဇူးပြု၍ ဖိုင်များကို အရင်ရွေးချယ်ပါ။");
        return;
    }

    processBtn.disabled = true;
    processBtn.textContent = "လုပ်ဆောင်နေသည်...";

    exportBtn.disabled = true;

    processedPages = [];
    blankCounter = 0;
    splitControl.hidden = true;

    try {
        for (const file of selectedFiles) {
            if (isImageFile(file)) {
                await addImageFile(file);

            } else if (
                PDF_EXT.test(file.name) ||
                file.type === "application/pdf"
            ) {
                await processPdf(file);

            } else if (
                ARCHIVE_EXT.test(file.name) ||
                file.type.includes("zip")
            ) {
                await processArchive(file);

            } else {
                console.warn("မပံ့ပိုးသော ဖိုင်ကို ကျော်သွားသည်:", file.name);
            }
        }

        renderPreview();

        if (!processedPages.length) {
            alert(
                "အသုံးပြုနိုင်သော စာမျက်နှာ မတွေ့ပါ။ ဖိုင်အမျိုးအစားနှင့် Browser ပံ့ပိုးမှုကို စစ်ဆေးပါ။"
            );
        }

    } catch (error) {
        console.error(error);
        alert(`လုပ်ဆောင်မှု မအောင်မြင်ပါ: ${error.message}`);

    } finally {
        processBtn.disabled = false;
        processBtn.textContent = "ဖိုင်များကို ပြင်ဆင်ရန်";
    }
});

async function rebuildExistingSplits() {
    const spreadGroups = [];

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        if (page.sourceType === "spread" && page.sourceImage) {
            let group = spreadGroups.find(
                g => g.image === page.sourceImage
            );

            if (!group) {
                group = {
                    image: page.sourceImage,
                    indexes: []
                };

                spreadGroups.push(group);
            }

            group.indexes.push(i);
        }
    }

    for (const group of spreadGroups) {
        const width = group.image.naturalWidth;
        const height = group.image.naturalHeight;

        const leftWidth = Math.floor(
            width * splitPosition / 100
        );

        const rightWidth = width - leftWidth;

        const rightCanvas = cropPage(
            group.image,
            leftWidth,
            0,
            rightWidth,
            height
        );

        const leftCanvas = cropPage(
            group.image,
            0,
            0,
            leftWidth,
            height
        );

        for (const index of group.indexes) {
            const page = processedPages[index];

            const canvas = page.side === "right"
                ? rightCanvas
                : leftCanvas;

            const blob = await canvasToBlob(canvas, "image/png");

            page.blob = blob;
            page.dataUrl = await readAsDataURL(blob);
            page.width = canvas.width;
            page.height = canvas.height;
        }
    }

    renderPreview();
}

function renderPreview() {
    pageGrid.innerHTML = "";

    if (!processedPages.length) {
        pageGrid.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">▤</div>
                <p>မန်ဂါစာမျက်နှာများ ဤနေရာတွင် ပေါ်လာပါမည်။</p>
            </div>
        `;
    }

    processedPages.forEach((page, index) => {
        const card = document.createElement("div");
        card.className = "page-card";

        const info = document.createElement("div");
        info.className = "page-info";

        const title = document.createElement("strong");

        title.textContent =
            `စာမျက်နှာ ${String(index + 1).padStart(3, "0")}`;

        info.appendChild(title);

        if (page.type === "blank" || page.sourceType === "spread") {
            const badge = document.createElement("span");
            badge.className = "page-badge";

            badge.textContent = page.type === "blank"
                ? (page.autoInserted
                    ? "အလိုအလျောက် အလွတ်"
                    : "စာမျက်နှာအလွတ်")
                : `ခွဲထားသော ${page.side === "right" ? "ညာဘက်" : "ဘယ်ဘက်"}`;

            info.appendChild(badge);
        }

        const wrapper = document.createElement("div");
        wrapper.className = "page-img-wrapper";

        const image = document.createElement("img");

        image.src = page.dataUrl;
        image.alt = `စာမျက်နှာ ${index + 1}`;
        image.className = "page-image";

        wrapper.appendChild(image);

        const actions = document.createElement("div");
        actions.className = "card-actions";

        const insertButton = document.createElement("button");

        insertButton.type = "button";
        insertButton.textContent = "+ အလွတ်ထည့်ရန်";

        insertButton.addEventListener("click", () => {
            insertBlankAt(index);
        });

        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "del-btn";
        deleteButton.textContent = "ဖျက်ရန်";

        deleteButton.addEventListener("click", () => {
            deletePage(index);
        });

        actions.append(insertButton, deleteButton);

        card.append(info, wrapper, actions);
        pageGrid.appendChild(card);
    });

    totalCount.textContent = `စာမျက်နှာ ${processedPages.length} မျက်နှာ`;

    blankCounter = processedPages.filter(
        page => page.type === "blank"
    ).length;

    blankCount.textContent = `အလွတ်စာမျက်နှာများ: ${blankCounter}`;

    exportBtn.disabled = processedPages.length === 0;

    splitControl.hidden = !processedPages.some(
        page => page.sourceType === "spread"
    );
}

async function insertBlankAt(index) {
    const refPage = processedPages[index] || {
        width: 1200,
        height: 1750
    };

    const blank = await createBlankPage(
        refPage.width,
        refPage.height
    );

    processedPages.splice(index, 0, blank);

    renderPreview();
}


function deletePage(index) {
    const page = processedPages[index];

    if (!page) return;

    if (page.sourceType === "spread" && page.sourceImage) {
        const sourceImage = page.sourceImage;

        processedPages = processedPages.filter(item => {
            return !(
                item.sourceType === "spread" &&
                item.sourceImage === sourceImage
            );
        });
    } else {
        processedPages.splice(index, 1);
    }

    renderPreview();
}

async function exportZipOrCbz(format) {
    if (typeof JSZip === "undefined") {
        throw new Error("JSZip Library ကို အသုံးပြု၍မရပါ။");
    }

    const zip = new JSZip();
    const folder = zip.folder("manga_print_pages");

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        const blob = page.blob ||
            await (await fetch(page.dataUrl)).blob();

        const extensionByMime = {
            "image/jpeg": "jpg",
            "image/png": "png",
            "image/webp": "webp",
            "image/avif": "avif",
            "image/bmp": "bmp",
            "image/tiff": "tiff"
        };

        const extension = extensionByMime[blob.type] || "png";

        folder.file(
            `${String(i + 1).padStart(4, "0")}.${extension}`,
            blob
        );
    }

    const content = await zip.generateAsync({
        type: "blob"
    });

    downloadBlob(
        content,
        `manga_print_pages.${format}`
    );
}

async function exportPdf() {
    if (!window.jspdf || !window.jspdf.jsPDF) {
        throw new Error(
            "PDF ထုတ်ယူသည့် Library မတင်နိုင်ပါ။ Internet Connection ကို စစ်ဆေးပါ။"
        );
    }

    const { jsPDF } = window.jspdf;

    let doc = null;

    for (let i = 0; i < processedPages.length; i++) {
        const page = processedPages[i];

        const img = await loadImage(page.dataUrl);

        const orientation =
            img.naturalWidth >= img.naturalHeight
                ? "landscape"
                : "portrait";

        const widthPt = img.naturalWidth * 72 / 300;
        const heightPt = img.naturalHeight * 72 / 300;

        if (!doc) {
            doc = new jsPDF({
                orientation,
                unit: "pt",
                format: [widthPt, heightPt],
                compress: true
            });
        } else {
            doc.addPage(
                [widthPt, heightPt],
                orientation
            );
        }

        doc.addImage(
            page.dataUrl,
            "PNG",
            0,
            0,
            widthPt,
            heightPt,
            undefined,
            "FAST"
        );
    }

    doc.save("manga_print_pages.pdf");
}

function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

exportBtn.addEventListener("click", async () => {
    if (!processedPages.length) return;

    exportBtn.disabled = true;

    const originalText = exportBtn.textContent;

    exportBtn.textContent = "ဖိုင်ထုတ်ရန် ပြင်ဆင်နေသည်...";

    try {
        const format = document.getElementById("exportFormat").value;

        if (format === "pdf") {
            await exportPdf();
        } else {
            await exportZipOrCbz(format);
        }

    } catch (error) {
        console.error(error);
        alert(`ဖိုင်ထုတ်ယူမှု မအောင်မြင်ပါ: ${error.message}`);

    } finally {
        exportBtn.disabled = processedPages.length === 0;
        exportBtn.textContent = originalText;
    }
});

splitValue.textContent = `${splitPosition}%`;

renderPreview();
