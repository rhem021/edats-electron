// main.js
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs').promises;
const https = require('https');
const http = require('http');
const { URL } = require('url');

// --- PDF Library Setup ---
let PDFLib;
let PDFDocument, StandardFonts, rgb;

try {
  PDFLib = require('pdf-lib');
  ({ PDFDocument, StandardFonts, rgb } = PDFLib);
  console.log('pdf-lib loaded successfully in main process.');
} catch (error) {
  console.error('Failed to load pdf-lib in main process:', error);
  PDFLib = null;
  // Define placeholders to prevent ReferenceError if pdf-lib fails
  PDFDocument = null;
  StandardFonts = null;
  rgb = null;
}

// --- Helper Functions ---

// Helper function to fetch image data as a buffer (with redirect support)
async function fetchImageAsBuffer(url) {
  console.log(`Starting fetch for image: ${url}`);
  return new Promise((resolve, reject) => {
    const MAX_REDIRECTS = 5; // Prevent infinite redirect loops
    let redirectCount = 0;

    // Recursive function to handle redirects
    const doRequest = (requestUrl) => {
      if (redirectCount > MAX_REDIRECTS) {
        reject(new Error(`Too many redirects (${MAX_REDIRECTS}) while fetching image`));
        return;
      }

      const httpClient = requestUrl.startsWith('https:') ? require('https') : require('http');
      console.log(`Making request (${redirectCount + 1}) to: ${requestUrl}`);
      
      const req = httpClient.get(requestUrl, (res) => {
        console.log(`Received response for ${requestUrl}: ${res.statusCode}`);
        // console.log('Response headers:', res.headers); // Uncomment for debugging

        // Check for redirects (301, 302, 303, 307, 308)
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location
        ) {
          redirectCount++;
          // Properly resolve the redirect URL, handling relative paths
          let redirectUrl;
          try {
            redirectUrl = new URL(res.headers.location, requestUrl).href;
          } catch (urlErr) {
            console.error(`Failed to parse redirect URL: ${res.headers.location} from base ${requestUrl}`, urlErr);
            reject(new Error(`Failed to parse redirect URL: ${urlErr.message}`));
            res.destroy();
            return;
          }
          console.log(`Following redirect (${redirectCount}) to: ${redirectUrl}`);
          doRequest(redirectUrl); // Recursive call with the new URL
          res.destroy(); // Destroy the original response stream
          return;
        }

        // Check for successful response
        if (res.statusCode !== 200) {
          reject(new Error(`Failed to fetch image. Status code: ${res.statusCode}`));
          res.destroy();
          return;
        }

        // Check content type (basic check)
        const contentType = res.headers['content-type'] || '';
        if (!contentType.startsWith('image/')) {
          console.warn(`Warning: Response content-type is '${contentType}', expected 'image/*'. Proceeding anyway.`);
        }

        // Collect the image data
        const chunks = [];
        res.on('data', (chunk) => {
          chunks.push(chunk);
        });
        res.on('end', () => {
          const buffer = Buffer.concat(chunks);
          console.log(`Successfully fetched image (${buffer.length} bytes) from ${requestUrl}`);
          resolve(buffer);
        });
        res.on('error', (err) => {
          console.error(`Network error while fetching image from ${requestUrl}:`, err.message);
          reject(new Error(`Network error while fetching image: ${err.message}`));
        });
      });

      req.on('error', (err) => {
        console.error(`Request error for ${requestUrl}:`, err.message);
        reject(new Error(`Request error: ${err.message}`));
      });

      req.setTimeout(15000, () => { // 15 second timeout
        req.destroy();
        reject(new Error('Image fetch timeout'));
      });

      req.end();
    };

    // Start the initial request
    doRequest(url);
  });
}

function formatTimestamp(isoTimestamp) {
  const date = new Date(isoTimestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const year = date.getFullYear();
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');

  return `${month}-${day}-${year} ${hours}:${minutes}`;
}

// --- PDF Processing ---

// --- Enhanced PDF Overlay Function (using pdf-lib) ---
async function addOverlayToPDF(pdfBuffer, timestamp, signatureOfficer, signatureLink, overlayPositionStr) {
  try {
    if (!PDFLib) {
      throw new Error("pdf-lib is not loaded");
    }

    const pdfDoc = await PDFDocument.load(pdfBuffer);
    const firstPage = pdfDoc.getPage(0);
    const { width: pageWidth, height: pageHeight } = firstPage.getSize();

    const helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const helveticaBoldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const formattedTimestamp = formatTimestamp(timestamp);

    // --- Handle Predefined Position using Edge References ---
    let x, y;
    const leftMarginX = 10;
    const rightMarginX = -70;
    const topMarginY = -5;
    const receivedFontSize = 20;
    const cenroFontSize = 9;
    const timestampFontSize = 12;
    const officerFontSize = 12;
    const lineSpacing = 5; // Space between lines

    // Calculate heights for text lines
    const receivedLineHeight = receivedFontSize + lineSpacing;
    const cenroLineHeight = cenroFontSize + lineSpacing;
    const timestampLineHeight = timestampFontSize + lineSpacing;
    const officerLineHeight = officerFontSize + lineSpacing; // Space for the line break

    // Estimate signature image height (adjust later)
    const estimatedSignatureImageHeight = 40; // Increased estimate
    const totalTextBlockHeight = receivedLineHeight + cenroLineHeight + timestampLineHeight + officerLineHeight + estimatedSignatureImageHeight;

    if (overlayPositionStr === 'top-right') {
        const estimatedTextWidth = 100;
        x = pageWidth - rightMarginX - estimatedTextWidth;
        y = pageHeight - topMarginY - totalTextBlockHeight;
        console.log(`Calculated Top-Right position: X=${x}, Y=${y} (Page Width: ${pageWidth})`);
    } else {
        x = leftMarginX;
        y = pageHeight - topMarginY - totalTextBlockHeight;
        console.log(`Calculated Top-Left position: X=${x}, Y=${y}`);
    }

    const minWidthNeeded = 200;
    x = Math.max(leftMarginX, Math.min(x, pageWidth - rightMarginX - minWidthNeeded));

        // --- Add Text Overlay ---
// Add "RECEIVED" overlay
firstPage.drawText('RECEIVED', {
  x: x,
  y: y + cenroFontSize + timestampFontSize + officerFontSize + estimatedSignatureImageHeight,
  size: receivedFontSize,
  font: helveticaBoldFont,
  color: rgb(1, 0, 0), // Red color
  opacity: 0.7
});

// Add "DENR-CENRO Paracelis" subtitle
firstPage.drawText('DENR-CENRO Paracelis', {
  x: x,
  y: y + timestampFontSize + officerFontSize + estimatedSignatureImageHeight,
  size: cenroFontSize,
  font: helveticaFont,
  color: rgb(0, 0, 0), // Black color
  opacity: 0.7
});

// Add timestamp
firstPage.drawText(formattedTimestamp, {
  x: x,
  y: y + officerFontSize + estimatedSignatureImageHeight,
  size: timestampFontSize,
  font: helveticaFont,
  color: rgb(0, 0, 0), // Black color
  opacity: 0.7
});

    // Add signature officer name (without "Signed by:")
    firstPage.drawText(signatureOfficer, {
      x: x,
      y: y + (officerFontSize)*2.5,
      size: officerFontSize,
      font: helveticaFont,
      color: rgb(0, 0, 0), // Black color
      opacity: 0.7
    });

    // Optional: Add a subtle watermark across the page
    firstPage.drawText('RECEIVED', {
      x: pageWidth / 2 - 100,
      y: pageHeight / 2,
      size: 100,
      font: helveticaBoldFont,
      color: rgb(0.8, 0.8, 0.8), // Light gray
      opacity: 0.1,
      rotate: PDFLib.degrees(-45)
    });

    // --- Add Signature Image ---
    let imageDrawn = false; // Flag to check if image was drawn
    if (signatureLink) {
        try {
            console.log(`Fetching signature image from: ${signatureLink}`);
            
            // Convert Google Drive view link to direct download link if needed
            let directLink = signatureLink;
            if (signatureLink.includes('drive.google.com/file/d/')) {
                const fileIdMatch = signatureLink.match(/\/d\/([a-zA-Z0-9_-]+)/);
                if (fileIdMatch && fileIdMatch[1]) {
                    directLink = `https://drive.google.com/uc?export=download&id=${fileIdMatch[1]}`;
                    console.log(`Converted to direct download link: ${directLink}`);
                }
            }
            
            const imageBuffer = await fetchImageAsBuffer(directLink);
            console.log(`Successfully fetched image (${imageBuffer.length} bytes).`);

            let signatureImageEmbedding;
            const lowerCaseLink = directLink.toLowerCase();
            if (lowerCaseLink.endsWith('.png')) {
                signatureImageEmbedding = await pdfDoc.embedPng(imageBuffer);
                console.log("Embedded image as PNG");
            } else if (lowerCaseLink.endsWith('.jpg') || lowerCaseLink.endsWith('.jpeg')) {
                signatureImageEmbedding = await pdfDoc.embedJpg(imageBuffer);
                console.log("Embedded image as JPG");
            } else {
                 console.warn(`Unsupported image format for link: ${directLink}. Trying PNG then JPG...`);
                 try {
                     signatureImageEmbedding = await pdfDoc.embedPng(imageBuffer);
                     console.log("Successfully embedded image as PNG (fallback)");
                 } catch (pngErr) {
                     console.warn(`Failed to embed as PNG: ${pngErr.message}. Trying JPG...`);
                     signatureImageEmbedding = await pdfDoc.embedJpg(imageBuffer);
                     console.log("Successfully embedded image as JPG (fallback)");
                 }
            }

            const imageDims = signatureImageEmbedding.size();
            console.log(`Original image dimensions: ${imageDims.width}x${imageDims.height}`);
            const maxWidth = 150;
            const maxHeight = 30;

            let drawWidth = imageDims.width;
            let drawHeight = imageDims.height;

            // Scale image to fit within maxWidth/maxHeight while maintaining aspect ratio
            if (drawWidth > maxWidth || drawHeight > maxHeight) {
                const scaleX = maxWidth / drawWidth;
                const scaleY = maxHeight / drawHeight;
                const scale = Math.min(scaleX, scaleY);
                drawWidth = drawWidth * scale;
                drawHeight = drawHeight * scale;
                console.log(`Scaled image to: ${drawWidth}x${drawHeight}`);
            }

                        // Calculate the X position to center the image relative to the text
            const imageX = x; // Align left edge of image with text
            // Position the image to overlay both timestamp and name
            const imageY = y;

            console.log(`Positioning image at: (${imageX}, ${imageY}) with size ${drawWidth}x${drawHeight}`);
            
            // Draw the signature image
            firstPage.drawImage(signatureImageEmbedding, {
                x: imageX + 15,
                y: imageY + 25,
                width: drawWidth,
                height: drawHeight,
            });
            
            console.log(`Successfully embedded signature image.`);
            imageDrawn = true; // Set flag to true

        } catch (imageError) {
            console.error(`Failed to fetch or embed signature image from ${signatureLink}:`, imageError.message);
            console.error(`Full error:`, imageError);
            // Log the error but don't fail the whole PDF processing
        }
    } else {
        console.log("No signature link provided, skipping image overlay.");
    }

    const modifiedPdfBytes = await pdfDoc.save();
    return Buffer.from(modifiedPdfBytes);

  } catch (error) {
    console.error('Error adding overlay to PDF:', error);
    throw error; // Re-throw to be caught by the main handler
  }
}

// --- Electron App Setup ---

function createWindow() {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.loadFile('renderer/index.html');
  mainWindow.webContents.openDevTools();
}

// Handle file selection
ipcMain.handle('select-file', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'PDF Files', extensions: ['pdf'] }]
  });

  if (!result.canceled && result.filePaths.length > 0) {
    const filePath = result.filePaths[0];
    const fileName = path.basename(filePath);
    const fileBuffer = await fs.readFile(filePath);
    const fileStats = await fs.stat(filePath);

    const tempDir = app.getPath('temp');
    const tempFilePath = path.join(tempDir, fileName);
    await fs.writeFile(tempFilePath, fileBuffer);

    return {
      canceled: false,
      filePaths: result.filePaths,
      tempPreviewPath: `file://${tempFilePath}`,
      fileData: fileBuffer.toString('base64'),
      fileName: fileName,
      fileSize: fileStats.size,
      fileType: 'application/pdf'
    };
  }

  return { canceled: true };
});

// Handle PDF fetching from URL
ipcMain.handle('fetch-pdf-from-url', async (event, urlString) => {
  console.log("Main process received request to fetch PDF from URL:", urlString);
  try {
    let urlObj;
    try {
        urlObj = new URL(urlString);
    } catch (urlError) {
        throw new Error(`Invalid URL provided: ${urlError.message}`);
    }

    let finalUrl = urlString;
    let fileName = 'fetched_document.pdf';

    if (urlObj.hostname === 'drive.google.com' && urlObj.pathname.includes('/file/d/')) {
        console.log("Detected Google Drive 'view' URL, attempting conversion to direct download link.");
        try {
            const pathSegments = urlObj.pathname.split('/');
            const fileIdIndex = pathSegments.indexOf('d');
            if (fileIdIndex !== -1 && fileIdIndex + 1 < pathSegments.length) {
                const fileId = pathSegments[fileIdIndex + 1];

                if (fileId) {
                    // Corrected the URL construction (removed extra space)
                    finalUrl = `https://drive.google.com/uc?export=download&id=${fileId}`;
                    console.log(`Converted to direct download URL: ${finalUrl}`);

                    if (fileIdIndex + 2 < pathSegments.length) {
                        let potentialName = pathSegments[fileIdIndex + 2];
                        if (potentialName && potentialName.includes('.pdf')) {
                            fileName = decodeURIComponent(potentialName);
                        } else if (potentialName && potentialName !== 'view') {
                             fileName = decodeURIComponent(potentialName) + '.pdf';
                        }
                    }
                } else {
                    console.warn("Could not extract File ID from Google Drive URL. Using original URL.");
                }
            } else {
                 console.warn("Google Drive URL format not recognized for automatic conversion. Using original URL.");
            }
        } catch (conversionError) {
            console.error("Error during Google Drive URL conversion:", conversionError.message);
        }
    } else {
        try {
            const urlPath = urlObj.pathname;
            const lastSlashIndex = urlPath.lastIndexOf('/');
            if (lastSlashIndex !== -1 && lastSlashIndex < urlPath.length - 1) {
                const potentialName = urlPath.substring(lastSlashIndex + 1);
                if (potentialName.includes('.pdf') || potentialName.includes('.PDF')) {
                     fileName = decodeURIComponent(potentialName);
                }
            }
        } catch (e) {
            console.warn("Could not determine filename from non-Google Drive URL path, using default.");
        }
    }

    const httpClient = finalUrl.startsWith('https:') ? https : http;

    const buffer = await new Promise((resolve, reject) => {
        const req = httpClient.get(finalUrl, (res) => {
            console.log(`Received response for ${finalUrl}: ${res.statusCode}`);

            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                 // Properly resolve the redirect URL
                 let redirectUrl;
                 try {
                     redirectUrl = new URL(res.headers.location, finalUrl).href;
                 } catch (urlErr) {
                     console.error(`Failed to parse redirect URL: ${res.headers.location} from base ${finalUrl}`, urlErr);
                     reject(new Error(`Failed to parse redirect URL: ${urlErr.message}`));
                     res.destroy();
                     return;
                 }
                 console.log(`Following redirect to: ${redirectUrl}`);
                 const redirectClient = redirectUrl.startsWith('https:') ? https : http;
                 const redirectReq = redirectClient.get(redirectUrl, (redirectRes) => {
                     console.log(`Received response for redirected URL ${redirectUrl}: ${redirectRes.statusCode}`);
                     if (redirectRes.statusCode >= 300 && redirectRes.statusCode < 400 && redirectRes.headers.location) {
                         reject(new Error(`Double redirect detected to ${redirectRes.headers.location}. Please use the direct download link if available.`));
                         redirectRes.destroy();
                         return;
                     }
                     if (redirectRes.statusCode < 200 || redirectRes.statusCode >= 300) {
                         reject(new Error(`HTTP ${redirectRes.statusCode}: Failed to fetch PDF after redirect.`));
                         redirectRes.destroy();
                         return;
                     }
                     handleSuccessfulResponse(redirectRes, resolve, reject);
                 });
                 redirectReq.on('error', (error) => {
                     console.error(`Redirect request error for ${redirectUrl}:`, error);
                     reject(new Error(`Network error on redirect: ${error.message}`));
                 });
                 redirectReq.setTimeout(30000, () => {
                     redirectReq.destroy();
                     reject(new Error('Redirect request timeout'));
                 });
                 redirectReq.end();
                 res.destroy();
                 return;
            }

            if (res.statusCode < 200 || res.statusCode >= 300) {
                reject(new Error(`HTTP ${res.statusCode}: Failed to fetch PDF.`));
                res.destroy();
                return;
            }

            handleSuccessfulResponse(res, resolve, reject);

        });

        const handleSuccessfulResponse = (response, resolve, reject) => {
             const contentType = response.headers['content-type'] || response.headers['Content-Type'] || '';
            if (!contentType.includes('application/pdf')) {
                 console.warn(`Warning: Content-Type is '${contentType}', expected 'application/pdf'. Proceeding anyway.`);
            }

            const chunks = [];
            response.on('data', (chunk) => {
                chunks.push(chunk);
            });
            response.on('end', () => {
                const buffer = Buffer.concat(chunks);
                resolve(buffer);
            });
        };

        req.on('error', (error) => {
            console.error(`Request error for ${finalUrl}:`, error);
            reject(new Error(`Network error: ${error.message}`));
        });

        req.setTimeout(30000, () => {
            req.destroy();
            reject(new Error('Request timeout'));
        });

        req.end();
    });

    console.log(`Successfully fetched ${buffer.length} bytes.`);

    if (buffer.length === 0) {
        throw new Error('Fetched PDF is empty.');
    }

    const fileData = buffer.toString('base64');

    const tempDir = app.getPath('temp');
    const tempFilePath = path.join(tempDir, fileName);
    await fs.writeFile(tempFilePath, buffer);

    return {
        success: true,
        fileName: fileName,
        fileData: fileData,
        fileSize: buffer.length,
        fileType: 'application/pdf',
        tempPreviewPath: `file://${tempFilePath}`
    };

  } catch (error) {
    console.error("Error in main process while fetching PDF:", error);
    return {
        success: false,
        error: error.message
    };
  }
});

// Handle document processing
ipcMain.handle('process-document', async (event, data) => {
  let localProcessedPath = null;
  try {
    console.log("Received data in main process for processing:", {
        originalName: data.originalName,
        timestamp: data.timestamp,
        signatureOfficer: data.signatureOfficer,
        signatureLink: data.signatureLink,
        documentId: data.documentId,
        overlayPosition: data.overlayPosition
    });

    const originalPdfBuffer = Buffer.from(data.pdfBase64, 'base64');

    let processedPdfBuffer;
    if (PDFLib) {
        processedPdfBuffer = await addOverlayToPDF(
            originalPdfBuffer,
            data.timestamp,
            data.signatureOfficer,
            data.signatureLink,
            data.overlayPosition
        );
        console.log("PDF processed with overlay successfully.");
    } else {
        console.warn("pdf-lib not available, uploading original file.");
        processedPdfBuffer = originalPdfBuffer;
    }

    const downloadsPath = app.getPath('downloads');
    const processedFileName = `RECEIVED_${new Date().toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)}_${data.originalName}`;
    localProcessedPath = path.join(downloadsPath, processedFileName);
    await fs.writeFile(localProcessedPath, processedPdfBuffer);
    console.log("Processed PDF saved locally:", localProcessedPath);

    const processedPdfBase64 = processedPdfBuffer.toString('base64');

    const apiData = {
      ...data,
      pdfBase64: processedPdfBase64,
      processedFileName: processedFileName
    };

    console.log("Sending processed PDF to Google Apps Script...");
    // Corrected the URL (removed extra spaces)
    const response = await fetch('https://script.google.com/macros/s/AKfycbwym9GBMOnBJmfQg2ClboHeH5LTj3MgqQA6fFObvKjm7QNLnvoafIB-WI9gS14vWGcQ-w/exec', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(apiData)
    });

    if (!response.ok) {
      throw new Error(`Network response was not ok: ${response.status} ${response.statusText}`);
    }

    const result = await response.json();
    console.log("Received response from GAS:", result);

    return {
      ...result,
      localFilePath: localProcessedPath,
      modifiedFileName: processedFileName
    };

  } catch (error) {
    console.error('Error in main process during document handling:', error);
    if (localProcessedPath) {
        try { await fs.unlink(localProcessedPath); } catch (unlinkErr) { 
            console.warn("Could not delete temporary file:", unlinkErr.message); 
        }
    }
    return {
      status: 'error',
      message: 'Processing failed: ' + error.toString()
    };
  }
});

app.whenReady().then(() => {
  createWindow();

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});