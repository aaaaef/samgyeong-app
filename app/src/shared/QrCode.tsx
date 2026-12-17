import { QRCodeSVG } from 'qrcode.react';

/** QR은 모두 이 컴포넌트로 그린다. 여백(4칸)이 들어 있어 어두운 바탕에서도 읽힌다 */
export function QrCode({ value, size, label }: { value: string; size: number; label: string }) {
  return (
    <QRCodeSVG
      value={value}
      size={size}
      level="M"
      marginSize={4}
      bgColor="#ffffff"
      fgColor="#2a251f"
      role="img"
      aria-label={label}
    />
  );
}
