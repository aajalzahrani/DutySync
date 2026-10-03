export type PersonnelViewerInsets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type PersonnelViewerFrame = {
  top: number;
  bottom: number;
  height: number;
};

export const PERSONNEL_VIEWER_GEOMETRY = Object.freeze({
  minimumVisualGap: 8,
  toolbarContentHeight: 64,
  footerContentHeight: 64,
  toolbarButtonSize: 44,
  footerButtonSize: 42,
  canvasPadding: 12,
  errorStripHeight: 72,
});

export function calculatePersonnelDocumentViewerLayout(input: {
  width: number;
  height: number;
  insets: PersonnelViewerInsets;
  errorVisible?: boolean;
}) {
  const width = Math.max(1, Number(input.width) || 1);
  const height = Math.max(1, Number(input.height) || 1);
  const insets = {
    top: Math.max(0, Number(input.insets?.top) || 0),
    right: Math.max(0, Number(input.insets?.right) || 0),
    bottom: Math.max(0, Number(input.insets?.bottom) || 0),
    left: Math.max(0, Number(input.insets?.left) || 0),
  };
  const gap = PERSONNEL_VIEWER_GEOMETRY.minimumVisualGap;
  const toolbarHeight = insets.top + gap + PERSONNEL_VIEWER_GEOMETRY.toolbarContentHeight;
  const footerHeight = insets.bottom + gap + PERSONNEL_VIEWER_GEOMETRY.footerContentHeight;
  const errorStripHeight = input.errorVisible ? PERSONNEL_VIEWER_GEOMETRY.errorStripHeight : 0;
  const contentHeight = Math.max(1, height - toolbarHeight - footerHeight - errorStripHeight);
  const usableWidth = Math.max(1, width - insets.left - insets.right);
  const availablePreviewWidth = Math.max(1, Math.min(usableWidth - PERSONNEL_VIEWER_GEOMETRY.canvasPadding * 2, 920));
  const availablePreviewHeight = Math.max(1, contentHeight - PERSONNEL_VIEWER_GEOMETRY.canvasPadding * 2);
  const toolbarButtonTop = insets.top + gap + (PERSONNEL_VIEWER_GEOMETRY.toolbarContentHeight - PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize) / 2;
  const footerButtonBottom = height - insets.bottom - gap - (PERSONNEL_VIEWER_GEOMETRY.footerContentHeight - PERSONNEL_VIEWER_GEOMETRY.footerButtonSize) / 2;

  return {
    insets,
    usableWidth,
    availablePreviewWidth,
    availablePreviewHeight,
    toolbar: { top: 0, bottom: toolbarHeight, height: toolbarHeight } as PersonnelViewerFrame,
    content: { top: toolbarHeight, bottom: toolbarHeight + contentHeight, height: contentHeight } as PersonnelViewerFrame,
    footer: { top: height - footerHeight, bottom: height, height: footerHeight } as PersonnelViewerFrame,
    closeButton: { top: toolbarButtonTop, bottom: toolbarButtonTop + PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize, height: PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize } as PersonnelViewerFrame,
    printButton: { top: toolbarButtonTop, bottom: toolbarButtonTop + PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize, height: PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize } as PersonnelViewerFrame,
    shareButton: { top: toolbarButtonTop, bottom: toolbarButtonTop + PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize, height: PERSONNEL_VIEWER_GEOMETRY.toolbarButtonSize } as PersonnelViewerFrame,
    footerButton: { top: footerButtonBottom - PERSONNEL_VIEWER_GEOMETRY.footerButtonSize, bottom: footerButtonBottom, height: PERSONNEL_VIEWER_GEOMETRY.footerButtonSize } as PersonnelViewerFrame,
    errorStripHeight,
  };
}
