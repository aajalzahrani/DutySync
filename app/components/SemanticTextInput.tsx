import React from 'react';
import { TextInput } from 'react-native';

import type { SemanticTextInputProps } from './SemanticTextInput.types';

export default function SemanticTextInput(props: SemanticTextInputProps) {
  const {
    semanticType: _semanticType,
    options: _options,
    minimum: _minimum,
    maximum: _maximum,
    step: _step,
    'aria-invalid': _ariaInvalid,
    ...inputProps
  } = props;
  return <TextInput {...inputProps} />;
}
