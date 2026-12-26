import React from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';

type DutySyncIoniconsProps = {
  name: string;
  size?: number;
  color?: string;
  style?: any;
  accessibilityLabel?: string;
  testID?: string;
  [key: string]: any;
};

type SvgNode = React.ReactNode;

const element = (
  tag: string,
  props: Record<string, unknown>,
  ...children: SvgNode[]
) => React.createElement(tag as any, props, ...children);

function iconNodes(rawName: string, color: string): SvgNode[] {
  const name = String(rawName || '').toLowerCase();

  const base = {
    fill: 'none',
    stroke: color,
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  };

  const E = (
    tag: string,
    props: Record<string, unknown>,
    key: string,
  ) => element(tag, { ...base, ...props, key });

  const has = (...terms: string[]) =>
    terms.some((term) => name.includes(term));

  if (has('close-circle')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 9 }, 'a'),
      E('line', { x1: 9, y1: 9, x2: 15, y2: 15 }, 'b'),
      E('line', { x1: 15, y1: 9, x2: 9, y2: 15 }, 'c'),
    ];
  }

  if (has('close')) {
    return [
      E('line', { x1: 5, y1: 5, x2: 19, y2: 19 }, 'a'),
      E('line', { x1: 19, y1: 5, x2: 5, y2: 19 }, 'b'),
    ];
  }

  if (has('search')) {
    return [
      E('circle', { cx: 10.5, cy: 10.5, r: 6.5 }, 'a'),
      E('line', { x1: 15.5, y1: 15.5, x2: 21, y2: 21 }, 'b'),
    ];
  }

  if (has('menu')) {
    return [
      E('line', { x1: 4, y1: 7, x2: 20, y2: 7 }, 'a'),
      E('line', { x1: 4, y1: 12, x2: 20, y2: 12 }, 'b'),
      E('line', { x1: 4, y1: 17, x2: 20, y2: 17 }, 'c'),
    ];
  }

  if (has('chevron-forward', 'chevron-right')) {
    return [
      E('polyline', { points: '9 5 16 12 9 19' }, 'a'),
    ];
  }

  if (has('chevron-back', 'chevron-left')) {
    return [
      E('polyline', { points: '15 5 8 12 15 19' }, 'a'),
    ];
  }

  if (has('chevron-up')) {
    return [
      E('polyline', { points: '5 15 12 8 19 15' }, 'a'),
    ];
  }

  if (has('chevron-down')) {
    return [
      E('polyline', { points: '5 9 12 16 19 9' }, 'a'),
    ];
  }

  if (has('arrow-forward', 'arrow-right')) {
    return [
      E('line', { x1: 4, y1: 12, x2: 20, y2: 12 }, 'a'),
      E('polyline', { points: '14 6 20 12 14 18' }, 'b'),
    ];
  }

  if (has('arrow-back', 'arrow-left')) {
    return [
      E('line', { x1: 20, y1: 12, x2: 4, y2: 12 }, 'a'),
      E('polyline', { points: '10 6 4 12 10 18' }, 'b'),
    ];
  }

  if (has('download')) {
    return [
      E('line', { x1: 12, y1: 3, x2: 12, y2: 15 }, 'a'),
      E('polyline', { points: '7 10 12 15 17 10' }, 'b'),
      E('path', { d: 'M4 19h16' }, 'c'),
    ];
  }

  if (has('upload')) {
    return [
      E('line', { x1: 12, y1: 21, x2: 12, y2: 9 }, 'a'),
      E('polyline', { points: '7 14 12 9 17 14' }, 'b'),
      E('path', { d: 'M4 5h16' }, 'c'),
    ];
  }

  if (has('refresh', 'reload', 'sync')) {
    return [
      E('path', { d: 'M20 6v5h-5' }, 'a'),
      E('path', { d: 'M18.5 9A7.5 7.5 0 1 0 19 15' }, 'b'),
    ];
  }

  if (has('sunny', 'sun-outline')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 4 }, 'a'),
      E('line', { x1: 12, y1: 2, x2: 12, y2: 5 }, 'b'),
      E('line', { x1: 12, y1: 19, x2: 12, y2: 22 }, 'c'),
      E('line', { x1: 2, y1: 12, x2: 5, y2: 12 }, 'd'),
      E('line', { x1: 19, y1: 12, x2: 22, y2: 12 }, 'e'),
      E('line', { x1: 4.9, y1: 4.9, x2: 7, y2: 7 }, 'f'),
      E('line', { x1: 17, y1: 17, x2: 19.1, y2: 19.1 }, 'g'),
      E('line', { x1: 17, y1: 7, x2: 19.1, y2: 4.9 }, 'h'),
      E('line', { x1: 4.9, y1: 19.1, x2: 7, y2: 17 }, 'i'),
    ];
  }

  if (has('moon')) {
    return [
      E('path', {
        d: 'M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z',
      }, 'a'),
    ];
  }

  if (has('time', 'alarm', 'stopwatch')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 9 }, 'a'),
      E('line', { x1: 12, y1: 7, x2: 12, y2: 12 }, 'b'),
      E('line', { x1: 12, y1: 12, x2: 16, y2: 14 }, 'c'),
    ];
  }

  if (has('pulse')) {
    return [
      E('polyline', {
        points: '3 13 7 13 9.5 7 13 18 15.5 11 18 13 21 13',
      }, 'a'),
    ];
  }

  if (has('people')) {
    return [
      E('circle', { cx: 9, cy: 8, r: 3 }, 'a'),
      E('path', { d: 'M3.5 19c.5-4 2.5-6 5.5-6s5 2 5.5 6' }, 'b'),
      E('circle', { cx: 17, cy: 9, r: 2.5 }, 'c'),
      E('path', { d: 'M15 14c3 0 5 1.5 5.5 5' }, 'd'),
    ];
  }

  if (has('person-add')) {
    return [
      E('circle', { cx: 9, cy: 8, r: 3 }, 'a'),
      E('path', { d: 'M3.5 19c.5-4 2.5-6 5.5-6 2 0 3.5.8 4.5 2.3' }, 'b'),
      E('line', { x1: 18, y1: 13, x2: 18, y2: 21 }, 'c'),
      E('line', { x1: 14, y1: 17, x2: 22, y2: 17 }, 'd'),
    ];
  }

  if (has('person', 'account')) {
    return [
      E('circle', { cx: 12, cy: 8, r: 3.5 }, 'a'),
      E('path', { d: 'M5 21c.7-5 3-7.5 7-7.5s6.3 2.5 7 7.5' }, 'b'),
    ];
  }

  if (has('calendar')) {
    return [
      E('rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }, 'a'),
      E('line', { x1: 3, y1: 10, x2: 21, y2: 10 }, 'b'),
      E('line', { x1: 8, y1: 3, x2: 8, y2: 7 }, 'c'),
      E('line', { x1: 16, y1: 3, x2: 16, y2: 7 }, 'd'),
      E('circle', {
        cx: 12,
        cy: 15,
        r: 1.2,
        fill: color,
        stroke: 'none',
      }, 'e'),
    ];
  }

  if (has('school', 'education', 'graduate')) {
    return [
      E('polygon', { points: '2.5 9 12 4 21.5 9 12 14' }, 'a'),
      E('path', { d: 'M6 11.5V16c3.5 2.5 8.5 2.5 12 0v-4.5' }, 'b'),
      E('line', { x1: 21.5, y1: 9, x2: 21.5, y2: 15 }, 'c'),
    ];
  }

  if (has('swap-horizontal')) {
    return [
      E('line', { x1: 4, y1: 8, x2: 18, y2: 8 }, 'a'),
      E('polyline', { points: '14 4 18 8 14 12' }, 'b'),
      E('line', { x1: 20, y1: 16, x2: 6, y2: 16 }, 'c'),
      E('polyline', { points: '10 12 6 16 10 20' }, 'd'),
    ];
  }

  if (has('notifications', 'bell')) {
    return [
      E('path', {
        d: 'M6 17h12l-1.5-2.5V10a4.5 4.5 0 0 0-9 0v4.5Z',
      }, 'a'),
      E('path', { d: 'M10 20h4' }, 'b'),
    ];
  }

  if (has('shield')) {
    return [
      E('path', { d: 'M12 3 20 6v5c0 5-3 8-8 10-5-2-8-5-8-10V6Z' }, 'a'),
      E('polyline', { points: '8.5 12 11 14.5 16 9.5' }, 'b'),
    ];
  }

  if (has('ticket')) {
    return [
      E('path', {
        d: 'M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4Z',
      }, 'a'),
      E('line', { x1: 12, y1: 7, x2: 12, y2: 17 }, 'b'),
    ];
  }

  if (has('document', 'file')) {
    return [
      E('path', { d: 'M6 3h8l4 4v14H6Z' }, 'a'),
      E('polyline', { points: '14 3 14 8 18 8' }, 'b'),
      E('line', { x1: 9, y1: 12, x2: 15, y2: 12 }, 'c'),
      E('line', { x1: 9, y1: 16, x2: 15, y2: 16 }, 'd'),
    ];
  }

  if (has('list')) {
    return [
      E('circle', { cx: 5, cy: 7, r: 1 }, 'a'),
      E('circle', { cx: 5, cy: 12, r: 1 }, 'b'),
      E('circle', { cx: 5, cy: 17, r: 1 }, 'c'),
      E('line', { x1: 9, y1: 7, x2: 20, y2: 7 }, 'd'),
      E('line', { x1: 9, y1: 12, x2: 20, y2: 12 }, 'e'),
      E('line', { x1: 9, y1: 17, x2: 20, y2: 17 }, 'f'),
    ];
  }

  if (has('bar-chart', 'analytics', 'stats-chart')) {
    return [
      E('line', { x1: 4, y1: 20, x2: 21, y2: 20 }, 'a'),
      E('rect', { x: 5, y: 12, width: 3, height: 6, rx: 0.5 }, 'b'),
      E('rect', { x: 10.5, y: 8, width: 3, height: 10, rx: 0.5 }, 'c'),
      E('rect', { x: 16, y: 4, width: 3, height: 14, rx: 0.5 }, 'd'),
    ];
  }

  if (has('heart')) {
    return [
      E('path', {
        d: 'M20.5 8.5c0 5-8.5 11-8.5 11S3.5 13.5 3.5 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 8.5 2.5Z',
      }, 'a'),
    ];
  }

  if (has('phone-portrait', 'phone-landscape', 'tablet-portrait', 'tablet-landscape')) {
    return [
      E('rect', { x: 6.5, y: 2.5, width: 11, height: 19, rx: 2 }, 'a'),
      E('line', { x1: 10, y1: 5.5, x2: 14, y2: 5.5 }, 'b'),
      E('circle', { cx: 12, cy: 18.5, r: 0.9, fill: color, stroke: 'none' }, 'c'),
    ];
  }

  if (has('call', 'phone')) {
    return [
      E('path', {
        d: 'M7 3 4 5c0 8 7 15 15 15l2-3-5-3-2 2c-3-1-5-3-6-6l2-2Z',
      }, 'a'),
    ];
  }

  if (has('cloud')) {
    const nodes: SvgNode[] = [
      E('path', {
        d: 'M6 18h11a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a4.5 4.5 0 0 0 0 9Z',
      }, 'a'),
    ];

    if (has('offline')) {
      nodes.push(E('line', {
        x1: 4,
        y1: 4,
        x2: 20,
        y2: 20,
      }, 'b'));
    } else if (has('done', 'check')) {
      nodes.push(E('polyline', {
        points: '9 14 11.5 16.5 16 12',
      }, 'b'));
    }

    return nodes;
  }

  if (has('library', 'book')) {
    return [
      E('rect', { x: 4, y: 5, width: 4, height: 15, rx: 1 }, 'a'),
      E('rect', { x: 10, y: 3, width: 4, height: 17, rx: 1 }, 'b'),
      E('path', { d: 'm16 6 3-1 3 14-3 1Z' }, 'c'),
    ];
  }

  if (has('options', 'sliders')) {
    return [
      E('line', { x1: 4, y1: 6, x2: 20, y2: 6 }, 'a'),
      E('circle', { cx: 9, cy: 6, r: 2 }, 'b'),
      E('line', { x1: 4, y1: 12, x2: 20, y2: 12 }, 'c'),
      E('circle', { cx: 15, cy: 12, r: 2 }, 'd'),
      E('line', { x1: 4, y1: 18, x2: 20, y2: 18 }, 'e'),
      E('circle', { cx: 11, cy: 18, r: 2 }, 'f'),
    ];
  }

  if (has('settings')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 3 }, 'a'),
      E('circle', { cx: 12, cy: 12, r: 8 }, 'b'),
      E('line', { x1: 12, y1: 2, x2: 12, y2: 5 }, 'c'),
      E('line', { x1: 12, y1: 19, x2: 12, y2: 22 }, 'd'),
      E('line', { x1: 2, y1: 12, x2: 5, y2: 12 }, 'e'),
      E('line', { x1: 19, y1: 12, x2: 22, y2: 12 }, 'f'),
    ];
  }

  if (has('grid', 'apps', 'dashboard')) {
    return [
      E('rect', { x: 4, y: 4, width: 6, height: 6, rx: 1 }, 'a'),
      E('rect', { x: 14, y: 4, width: 6, height: 6, rx: 1 }, 'b'),
      E('rect', { x: 4, y: 14, width: 6, height: 6, rx: 1 }, 'c'),
      E('rect', { x: 14, y: 14, width: 6, height: 6, rx: 1 }, 'd'),
    ];
  }

  if (has('home')) {
    return [
      E('polyline', { points: '3 11 12 3 21 11' }, 'a'),
      E('path', { d: 'M5 10v11h14V10' }, 'b'),
      E('path', { d: 'M9 21v-7h6v7' }, 'c'),
    ];
  }

  if (has('information')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 9 }, 'a'),
      E('line', { x1: 12, y1: 11, x2: 12, y2: 17 }, 'b'),
      E('circle', {
        cx: 12,
        cy: 7.5,
        r: 1,
        fill: color,
        stroke: 'none',
      }, 'c'),
    ];
  }

  if (has('warning', 'alert')) {
    return [
      E('path', { d: 'M12 3 22 21H2Z' }, 'a'),
      E('line', { x1: 12, y1: 9, x2: 12, y2: 14 }, 'b'),
      E('circle', {
        cx: 12,
        cy: 17.5,
        r: 0.9,
        fill: color,
        stroke: 'none',
      }, 'c'),
    ];
  }

  if (has('checkbox')) {
    return [
      E('rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }, 'a'),
      E('polyline', { points: '7.5 12 10.5 15 16.5 8.5' }, 'b'),
    ];
  }

  if (name === 'square-outline' || has('square')) {
    return [
      E('rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }, 'a'),
    ];
  }

  if (has('checkmark-circle', 'check-circle')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 9 }, 'a'),
      E('polyline', { points: '7.5 12 10.5 15 17 8.5' }, 'b'),
    ];
  }

  if (has('checkmark', 'check')) {
    return [
      E('polyline', { points: '4 12 9.5 17.5 20 7' }, 'a'),
    ];
  }

  if (has('add-circle')) {
    return [
      E('circle', { cx: 12, cy: 12, r: 9 }, 'a'),
      E('line', { x1: 12, y1: 8, x2: 12, y2: 16 }, 'b'),
      E('line', { x1: 8, y1: 12, x2: 16, y2: 12 }, 'c'),
    ];
  }

  if (has('add')) {
    return [
      E('line', { x1: 12, y1: 4, x2: 12, y2: 20 }, 'a'),
      E('line', { x1: 4, y1: 12, x2: 20, y2: 12 }, 'b'),
    ];
  }

  if (has('remove', 'minus')) {
    return [
      E('line', { x1: 4, y1: 12, x2: 20, y2: 12 }, 'a'),
    ];
  }

  if (has('open', 'external')) {
    return [
      E('path', { d: 'M13 5H5v14h14v-8' }, 'a'),
      E('polyline', { points: '14 3 21 3 21 10' }, 'b'),
      E('line', { x1: 21, y1: 3, x2: 11, y2: 13 }, 'c'),
    ];
  }

  if (has('eye-off')) {
    return [
      E('path', { d: 'M3 12s3.5-6 9-6 9 6 9 6-1.2 2-3.2 3.7' }, 'a'),
      E('line', { x1: 3, y1: 3, x2: 21, y2: 21 }, 'b'),
    ];
  }

  if (has('eye')) {
    return [
      E('path', { d: 'M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z' }, 'a'),
      E('circle', { cx: 12, cy: 12, r: 2.5 }, 'b'),
    ];
  }

  if (has('lock')) {
    return [
      E('rect', { x: 5, y: 10, width: 14, height: 11, rx: 2 }, 'a'),
      E('path', { d: 'M8 10V7a4 4 0 0 1 8 0v3' }, 'b'),
    ];
  }

  if (has('create', 'pencil', 'edit')) {
    return [
      E('path', { d: 'M4 20h4L19 9l-4-4L4 16Z' }, 'a'),
      E('line', { x1: 13, y1: 7, x2: 17, y2: 11 }, 'b'),
    ];
  }

  if (has('trash')) {
    return [
      E('polyline', { points: '4 7 20 7' }, 'a'),
      E('path', { d: 'M9 7V4h6v3' }, 'b'),
      E('path', { d: 'M7 7l1 14h8l1-14' }, 'c'),
    ];
  }

  if (has('mail')) {
    return [
      E('rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }, 'a'),
      E('polyline', { points: '4 7 12 13 20 7' }, 'b'),
    ];
  }

  if (has('location', 'pin')) {
    return [
      E('path', { d: 'M12 22s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12Z' }, 'a'),
      E('circle', { cx: 12, cy: 10, r: 2.5 }, 'b'),
    ];
  }

  if (has('camera')) {
    return [
      E('rect', { x: 3, y: 7, width: 18, height: 13, rx: 2 }, 'a'),
      E('path', { d: 'M8 7l2-3h4l2 3' }, 'b'),
      E('circle', { cx: 12, cy: 13, r: 3 }, 'c'),
    ];
  }

  if (has('filter', 'funnel')) {
    return [
      E('path', { d: 'M3 5h18l-7 8v6l-4 2v-8Z' }, 'a'),
    ];
  }

  if (has('ellipsis')) {
    return [
      E('circle', { cx: 5, cy: 12, r: 1.2, fill: color, stroke: 'none' }, 'a'),
      E('circle', { cx: 12, cy: 12, r: 1.2, fill: color, stroke: 'none' }, 'b'),
      E('circle', { cx: 19, cy: 12, r: 1.2, fill: color, stroke: 'none' }, 'c'),
    ];
  }

  if (has('play')) {
    return [
      E('polygon', { points: '8 5 19 12 8 19', fill: color }, 'a'),
    ];
  }

  if (has('pause')) {
    return [
      E('rect', { x: 7, y: 5, width: 3, height: 14, fill: color }, 'a'),
      E('rect', { x: 14, y: 5, width: 3, height: 14, fill: color }, 'b'),
    ];
  }

  if (has('log-out', 'exit')) {
    return [
      E('path', { d: 'M10 4H5v16h5' }, 'a'),
      E('line', { x1: 9, y1: 12, x2: 21, y2: 12 }, 'b'),
      E('polyline', { points: '16 7 21 12 16 17' }, 'c'),
    ];
  }

  return [
    E('circle', { cx: 12, cy: 12, r: 8 }, 'a'),
    E('circle', {
      cx: 12,
      cy: 12,
      r: 2,
      fill: color,
      stroke: 'none',
    }, 'b'),
  ];
}

function InlineIonicon({
  name,
  size = 24,
  color,
  style,
  accessibilityLabel,
  testID,
}: DutySyncIoniconsProps) {
  const flattened = (StyleSheet.flatten(style) || {}) as Record<string, any>;

  const {
    fontSize,
    fontFamily: _fontFamily,
    lineHeight: _lineHeight,
    color: styleColor,
    ...containerStyle
  } = flattened;

  const parsedSize = Number(size || fontSize || 24);
  const safeSize =
    Number.isFinite(parsedSize) && parsedSize > 0
      ? parsedSize
      : 24;

  const safeColor =
    typeof color === 'string'
      ? color
      : typeof styleColor === 'string'
        ? styleColor
        : '#061B35';

  const svg = element(
    'svg',
    {
      width: safeSize,
      height: safeSize,
      viewBox: '0 0 24 24',
      fill: 'none',
      focusable: 'false',
      'aria-hidden': accessibilityLabel ? undefined : true,
      'data-dutysync-icon': 'svg',
      style: {
        display: 'block',
        width: safeSize,
        height: safeSize,
      },
    },
    ...iconNodes(name, safeColor),
  );

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      testID={testID}
      style={[
        {
          width: safeSize,
          height: safeSize,
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        },
        containerStyle,
      ]}
    >
      {svg}
    </View>
  );
}

const DutySyncIonicons = Object.assign(
  React.memo(InlineIonicon),
  {
    glyphMap: {} as Record<string, number>,
    font: {} as Record<string, unknown>,
  },
);

export default DutySyncIonicons;