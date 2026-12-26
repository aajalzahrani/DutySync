import type { TextInputProps } from 'react-native';

export type SemanticInputOption = Readonly<{ label: string; value: string; disabled?: boolean }>;
export type SemanticInputType = 'text' | 'date' | 'time' | 'datetime-local' | 'number' | 'email' | 'url' | 'search' | 'tel';

export type SemanticTextInputProps = TextInputProps & {
  semanticType?: SemanticInputType;
  options?: readonly SemanticInputOption[];
  minimum?: string | number;
  maximum?: string | number;
  step?: string | number;
  'aria-invalid'?: boolean | 'true' | 'false';
};
