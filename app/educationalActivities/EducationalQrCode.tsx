import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildEducationalQrMatrix } from './educationalQrEncoder';

const QUIET_ZONE = 4;

export default function EducationalQrCode({ value, size = 260 }: { value: string; size?: number }) {
  const matrix = useMemo(() => buildEducationalQrMatrix(value), [value]);
  const cellSize = size / (matrix.length + QUIET_ZONE * 2);
  return (
    <View style={[styles.canvas, { width: size, height: size, padding: cellSize * QUIET_ZONE }]}>
      {matrix.map((row, rowIndex) => (
        <View key={`row_${rowIndex}`} style={{ flexDirection: 'row', height: cellSize }}>
          {row.map((dark, columnIndex) => (
            <View
              key={`${rowIndex}_${columnIndex}`}
              style={{ width: cellSize, height: cellSize, backgroundColor: dark ? '#061B35' : '#FFFFFF' }}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    backgroundColor: '#FFFFFF',
    alignSelf: 'center',
  },
});
