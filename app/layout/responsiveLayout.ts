export const RESPONSIVE_PHONE_WIDTHS = [320, 340, 360, 375, 390, 393, 402, 414, 430, 440] as const;
export const RESPONSIVE_FONT_SCALES = [1, 1.15, 1.3] as const;

export const FLOATING_TAB_BAR_HEIGHT = 70;
export const FLOATING_TAB_BAR_GAP = 8;
export const SCREEN_CONTENT_GAP = 16;

function finite(value: number, fallback: number) {
  return Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function scaledReadableWidth(minItemWidth: number, fontScale = 1) {
  const scale = clamp(finite(fontScale, 1), 1, 1.3);
  return Math.max(1, finite(minItemWidth, 1)) * (1 + ((scale - 1) * 0.65));
}

export function getResponsiveColumnCount({
  containerWidth,
  gap = 0,
  minItemWidth,
  maxColumns,
  itemCount,
  fontScale = 1,
}: {
  containerWidth: number;
  gap?: number;
  minItemWidth: number;
  maxColumns: number;
  itemCount: number;
  fontScale?: number;
}) {
  const count = Math.max(1, Math.floor(finite(itemCount, 1)));
  const maximum = clamp(Math.floor(finite(maxColumns, 1)), 1, count);
  const available = Math.max(0, finite(containerWidth, 0));
  const safeGap = Math.max(0, finite(gap, 0));
  const readableWidth = scaledReadableWidth(minItemWidth, fontScale);
  const fitting = Math.floor((available + safeGap) / (readableWidth + safeGap));
  return clamp(fitting || 1, 1, maximum);
}

export function getBalancedGridItemWidth({
  containerWidth,
  gap = 0,
  columns,
  itemCount,
  index,
}: {
  containerWidth: number;
  gap?: number;
  columns: number;
  itemCount: number;
  index: number;
}) {
  const count = Math.max(1, Math.floor(finite(itemCount, 1)));
  const safeColumns = clamp(Math.floor(finite(columns, 1)), 1, count);
  const safeIndex = clamp(Math.floor(finite(index, 0)), 0, count - 1);
  const safeGap = Math.max(0, finite(gap, 0));
  const available = Math.max(0, finite(containerWidth, 0));
  const finalRowCount = count % safeColumns || safeColumns;
  const finalRowStart = count - finalRowCount;
  const rowColumns = safeIndex >= finalRowStart ? finalRowCount : safeColumns;
  return Math.max(0, (available - (safeGap * (rowColumns - 1))) / rowColumns);
}

export function getFloatingTabBarLayout({
  bottomInset,
  viewportWidth,
}: {
  bottomInset: number;
  viewportWidth: number;
}) {
  const inset = Math.max(0, finite(bottomInset, 0));
  const compact = finite(viewportWidth, 390) < 360;
  return Object.freeze({
    bottom: inset + FLOATING_TAB_BAR_GAP,
    height: FLOATING_TAB_BAR_HEIGHT,
    horizontalInset: compact ? 10 : 16,
    paddingTop: 8,
    paddingBottom: 8,
  });
}

export function getTabScreenContentBottomPadding({
  bottomInset,
  includesBottomSafeArea,
  extraGap = SCREEN_CONTENT_GAP,
}: {
  bottomInset: number;
  includesBottomSafeArea: boolean;
  extraGap?: number;
}) {
  return FLOATING_TAB_BAR_HEIGHT
    + FLOATING_TAB_BAR_GAP
    + Math.max(0, finite(extraGap, SCREEN_CONTENT_GAP))
    + (includesBottomSafeArea ? 0 : Math.max(0, finite(bottomInset, 0)));
}
