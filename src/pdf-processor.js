// src/pdf-processor.js
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const fs = require('fs').promises;

async function addOverlayToPDF(pdfBuffer, timestamp, signature) {
  try {
    // Load the PDF
    const pdfDoc = await PDFDocument.load(pdfBuffer);
    
    // Get the first page
    const firstPage = pdfDoc.getPage(0);
    
    // Get page dimensions
    const { width, height } = firstPage.getSize();
    
    // Embed the Helvetica font
    const helveticaFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const helveticaBoldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    
    // Format the timestamp (mm-dd-yyyy hh:mm)
    const formattedTimestamp = formatTimestamp(timestamp);
    
    // Add "RECEIVED" overlay
    firstPage.drawText('RECEIVED', {
      x: 50,
      y: height - 100,
      size: 36,
      font: helveticaBoldFont,
      color: rgb(1, 0, 0), // Red color
      opacity: 0.7
    });
    
    // Add timestamp
    firstPage.drawText(formattedTimestamp, {
      x: 50,
      y: height - 140,
      size: 18,
      font: helveticaFont,
      color: rgb(0, 0, 0), // Black color
      opacity: 0.7
    });
    
    // Add signature
    firstPage.drawText(`Signature: ${signature}`, {
      x: 50,
      y: height - 170,
      size: 14,
      font: helveticaFont,
      color: rgb(0, 0, 0), // Black color
      opacity: 0.7
    });
    
    // Add watermark-style diagonal text across the page
    firstPage.drawText('RECEIVED', {
      x: width / 2 - 100,
      y: height / 2,
      size: 100,
      font: helveticaBoldFont,
      color: rgb(0.8, 0.8, 0.8), // Light gray
      opacity: 0.1,
      rotate: pdfLib.degrees(-45)
    });
    
    // Save the modified PDF
    const modifiedPdfBytes = await pdfDoc.save();
    
    return {
      success: true,
      pdfBytes: modifiedPdfBytes,
      fileName: `RECEIVED_${formattedTimestamp.replace(/[/: ]/g, '_')}.pdf`
    };
    
  } catch (error) {
    return {
      success: false,
      error: error.message
    };
  }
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

module.exports = { addOverlayToPDF, formatTimestamp };