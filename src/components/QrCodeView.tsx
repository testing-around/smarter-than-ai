import { View } from 'react-native';
import { qrMatrix } from '../qr/qrMatrix';
import { colors } from '../theme/colors';

interface Props {
  value: string;
  size?: number;
}

export function QrCodeView({ value, size = 240 }: Props) {
  const matrix = qrMatrix(value);
  const dim = matrix.length || 1;
  const cell = size / dim;
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: colors.white,
        padding: 0,
        alignSelf: 'center',
      }}
    >
      {matrix.map((row, rowIndex) => (
        <View key={`r-${rowIndex}`} style={{ flexDirection: 'row', height: cell }}>
          {row.map((dark, colIndex) => (
            <View
              key={`c-${rowIndex}-${colIndex}`}
              style={{
                width: cell,
                height: cell,
                backgroundColor: dark ? '#07111F' : colors.white,
              }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
