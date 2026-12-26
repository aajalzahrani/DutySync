import React, { useMemo, useState } from 'react';
import {
  LayoutChangeEvent,
  Platform,
  StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  ViewStyle,
} from 'react-native';

import { getBalancedGridItemWidth, getResponsiveColumnCount } from '../layout/responsiveLayout';

export default function AdaptiveGrid({
  children,
  minItemWidth,
  maxColumns = 2,
  gap = 12,
  style,
  itemStyle,
  testID,
}: {
  children: React.ReactNode;
  minItemWidth: number;
  maxColumns?: number;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  itemStyle?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { fontScale } = useWindowDimensions();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const items = useMemo(() => React.Children.toArray(children), [children]);

  const columns = measuredWidth > 0
    ? getResponsiveColumnCount({
      containerWidth: measuredWidth,
      gap,
      minItemWidth,
      maxColumns,
      itemCount: items.length || 1,
      fontScale,
    })
    : 1;

  const androidRows = useMemo(() => {
    if (Platform.OS !== 'android') return [];
    const result: React.ReactNode[][] = [];
    const safeColumns = Math.max(1, columns);
    for (let index = 0; index < items.length; index += safeColumns) {
      result.push(items.slice(index, index + safeColumns));
    }
    return result;
  }, [columns, items]);

  function handleLayout(event: LayoutChangeEvent) {
    const nextWidth = event.nativeEvent.layout.width;
    setMeasuredWidth((current) => Math.abs(current - nextWidth) < 0.5 ? current : nextWidth);
  }

  // Android is rendered as explicit rows rather than flexWrap + fractional
  // widths. This avoids Android pixel-rounding/gap interactions that can
  // wrap the second half-width card onto the next line while leaving the
  // unused half of the row visible.
  if (Platform.OS === 'android') {
    return (
      <View testID={testID} style={[styles.androidGrid, style]} onLayout={handleLayout}>
        {androidRows.map((row, rowIndex) => (
          <View
            key={`row-${rowIndex}`}
            style={[
              styles.androidRow,
              rowIndex < androidRows.length - 1 ? { marginBottom: gap } : null,
            ]}
          >
            {row.map((child, itemIndex) => (
              <View
                key={(child as any)?.key || `${rowIndex}-${itemIndex}`}
                style={[
                  styles.androidItem,
                  itemStyle,
                  itemIndex < row.length - 1 ? { marginRight: gap } : null,
                ]}
              >
                {child}
              </View>
            ))}
          </View>
        ))}
      </View>
    );
  }

  // Keep the already-audited iOS/web behavior unchanged.
  return (
    <View testID={testID} style={[styles.grid, { gap }, style]} onLayout={handleLayout}>
      {items.map((child, index) => (
        <View
          key={(child as any)?.key || index}
          style={[
            styles.item,
            {
              width: measuredWidth > 0
                ? getBalancedGridItemWidth({
                  containerWidth: measuredWidth,
                  gap,
                  columns,
                  itemCount: items.length,
                  index,
                })
                : '100%',
            },
            itemStyle,
          ]}
        >
          {child}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'stretch',
  },
  item: {
    minWidth: 0,
    alignSelf: 'stretch',
  },

  androidGrid: {
    width: '100%',
  },
  androidRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  androidItem: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
  },
});
