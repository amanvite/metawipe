import { PDFDocument, PDFName } from 'pdf-lib';

export async function scrubPdf(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const pdfDoc = await PDFDocument.load(bytes, {
    updateMetadata: false,
    ignoreEncryption: true,
  });

  pdfDoc.setTitle('');
  pdfDoc.setAuthor('');
  pdfDoc.setSubject('');
  pdfDoc.setKeywords([]);
  pdfDoc.setCreator('');
  pdfDoc.setProducer('');

  pdfDoc.catalog.delete(PDFName.of('Metadata'));
  delete pdfDoc.context.trailerInfo.Info;

  const saved = await pdfDoc.save({ useObjectStreams: true });
  return new Uint8Array(saved);
}