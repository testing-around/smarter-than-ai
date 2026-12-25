import qrcode from 'qrcode-generator';

export function joinUrlForRoom(serverUrl: string, code: string): string {
  const base = serverUrl.trim().replace(/\/+$/, '');
  const room = code.trim().toUpperCase();
  return `${base}/join/${room}`;
}

/** Boolean matrix, true = dark module. Pure JS so Android/iOS/web can draw it with Views. */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const matrix: boolean[][] = [];
  for (let row = 0; row < size; row += 1) {
    const line: boolean[] = [];
    for (let col = 0; col < size; col += 1) {
      line.push(qr.isDark(row, col));
    }
    matrix.push(line);
  }
  return matrix;
}
