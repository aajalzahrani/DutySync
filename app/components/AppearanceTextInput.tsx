import React, { forwardRef, useState } from 'react';
import { Platform, StyleSheet, TextInput as NativeTextInput, type TextInputProps } from 'react-native';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';

/** The original RN input in both modes, including RN Web. Unlike replacing a
 * field with a new HTML input, this preserves its complete native prop/ref and
 * event contract, secure-entry behavior, multiline and selection handling. */
const ThemedInput = forwardRef<NativeTextInput, TextInputProps>(function AppearanceTextInput(props, ref) {
  const { palette, resolved } = usePremiumAppearance();
  const [focused, setFocused] = useState(false);
  const supplied = StyleSheet.flatten(props.style) || {};
  // Preserve explicitly supplied semantic validation/selection tokens. Do not
  // infer status from arbitrary legacy hex colors or erase a reviewed error.
  const semanticBorders: readonly string[] = [palette.controlBorder, palette.focus, palette.danger, palette.success, palette.warning, palette.accent, palette.info];
  const semanticSurfaces: readonly string[] = [palette.control, palette.dangerSoft, palette.successSoft, palette.warningSoft, palette.selection];
  const onFocus: TextInputProps['onFocus'] = (event) => { setFocused(true); props.onFocus?.(event); };
  const onBlur: TextInputProps['onBlur'] = (event) => { setFocused(false); props.onBlur?.(event); };
  if (resolved === 'light') return <NativeTextInput {...props} ref={ref} onFocus={onFocus} onBlur={onBlur} />;
  return <NativeTextInput {...props} ref={ref}
    keyboardAppearance={props.keyboardAppearance || 'dark'}
    placeholderTextColor={palette.placeholder} selectionColor={palette.focus}
    onFocus={onFocus} onBlur={onBlur}
    style={[props.style, {
      color: props.editable === false ? palette.disabledText : palette.text,
      backgroundColor: props.editable === false ? palette.disabledSurface : semanticSurfaces.includes(String(supplied.backgroundColor)) ? supplied.backgroundColor : palette.control,
      borderColor: semanticBorders.includes(String(supplied.borderColor)) ? supplied.borderColor : palette.controlBorder,
      ...(Platform.OS === 'web' ? {
        outlineStyle: 'solid', outlineWidth: focused ? 2 : 0,
        outlineColor: palette.focus, outlineOffset: 2, colorScheme: 'dark', caretColor: palette.text,
      } : {}),
    } as any]} />;
});

// Preserve callers using TextInput.State as well as TextInput as a ref type.
export const TextInput = Object.assign(ThemedInput, { State: NativeTextInput.State });
export type TextInput = NativeTextInput;
