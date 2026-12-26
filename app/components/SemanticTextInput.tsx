import React from 'react';
import { TextInput } from 'react-native';

import type { SemanticTextInputProps } from './SemanticTextInput.types';
import { usePremiumAppearance } from '../appearance/PremiumAppearanceContext';

export default function SemanticTextInput(props: SemanticTextInputProps) {
  const {palette,resolved}=usePremiumAppearance();
  const {
    semanticType: _semanticType,
    options: _options,
    minimum: _minimum,
    maximum: _maximum,
    step: _step,
    'aria-invalid': _ariaInvalid,
    ...inputProps
  } = props;
  if(resolved==='light')return <TextInput {...inputProps} />;
  return <TextInput {...inputProps} keyboardAppearance={inputProps.keyboardAppearance || 'dark'}
    placeholderTextColor={palette.placeholder} selectionColor={palette.focus}
    style={[inputProps.style,{color:inputProps.editable===false?palette.disabledText:palette.text,
      backgroundColor:inputProps.editable===false?palette.disabledSurface:palette.control,borderColor:palette.controlBorder}]} />;
}
