import React from 'react';
import { StyleSheet } from 'react-native';

import type { SemanticTextInputProps } from './SemanticTextInput.types';


function normalizeWebStyle(style: any) {
  const result: Record<string, unknown> = { ...(StyleSheet.flatten(style) || {}) };
  const pairs: Array<[string, string, string]> = [
    ['paddingHorizontal', 'paddingLeft', 'paddingRight'],
    ['paddingVertical', 'paddingTop', 'paddingBottom'],
    ['marginHorizontal', 'marginLeft', 'marginRight'],
    ['marginVertical', 'marginTop', 'marginBottom'],
  ];
  pairs.forEach(([source, first, second]) => {
    if (result[source] !== undefined) {
      result[first] = result[source];
      result[second] = result[source];
      delete result[source];
    }
  });
  if (result.borderWidth !== undefined && result.borderStyle === undefined) result.borderStyle = 'solid';
  delete result.textAlignVertical;
  return result;
}

function webInputType(props: SemanticTextInputProps) {
  if (props.semanticType) return props.semanticType;
  if (props.secureTextEntry) return 'password';
  if (props.inputMode === 'email' || props.keyboardType === 'email-address') return 'email';
  if (props.inputMode === 'url' || props.keyboardType === 'url') return 'url';
  if (props.inputMode === 'search') return 'search';
  if (props.inputMode === 'tel' || props.keyboardType === 'phone-pad') return 'tel';
  return 'text';
}

export default function SemanticTextInput(props: SemanticTextInputProps) {
  const {
    semanticType,
    options,
    minimum,
    maximum,
    step,
    value,
    defaultValue,
    onChangeText,
    onChange,
    onFocus,
    onBlur,
    onSubmitEditing,
    style,
    multiline,
    editable = true,
    placeholder,
    maxLength,
    autoFocus,
    autoComplete,
    autoCapitalize,
    accessibilityLabel,
    testID,
    inputMode,
  } = props;
  const ariaInvalid = props['aria-invalid'];
  const flattened = normalizeWebStyle(style);
  const common: Record<string, unknown> = {
    value: value == null ? '' : String(value),
    defaultValue: value == null && defaultValue != null ? String(defaultValue) : undefined,
    disabled: editable === false,
    placeholder,
    maxLength,
    autoFocus,
    autoComplete,
    autoCapitalize,
    inputMode,
    'aria-label': accessibilityLabel,
    'aria-invalid': ariaInvalid,
    'data-testid': testID,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      onChangeText?.(event.currentTarget.value);
      onChange?.(event as any);
    },
    onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onFocus?.(event as any),
    onBlur: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => onBlur?.(event as any),
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      if (event.key === 'Enter' && !multiline) onSubmitEditing?.(event as any);
    },
    style: {
      width: '100%',
      boxSizing: 'border-box',
      fontFamily: 'inherit',
      ...flattened,
    },
  };

  if (options?.length) {
    return React.createElement(
      'select',
      common as any,
      options.map((option) => React.createElement('option', { key: option.value, value: option.value, disabled: option.disabled }, option.label)),
    );
  }

  if (multiline) {
    return React.createElement('textarea', { ...common, rows: 4 } as any);
  }

  return React.createElement('input', {
    ...common,
    type: webInputType(props),
    min: minimum,
    max: maximum,
    step,
  } as any);
}
