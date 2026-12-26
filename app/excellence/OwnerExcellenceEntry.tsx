import React, { useState } from 'react';
import { Modal } from 'react-native';

import ExcellenceHomeCard from './ExcellenceHomeCard';
import ExcellenceScreen from './ExcellenceScreen';

export default function OwnerExcellenceEntry({
  user,
  homeCardVariant = 'default',
}: {
  user: any;
  homeCardVariant?: 'default' | 'paired';
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ExcellenceHomeCard onPress={() => setOpen(true)} variant={homeCardVariant} />
      <Modal
        visible={open}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setOpen(false)}
      >
        <ExcellenceScreen user={user} onClose={() => setOpen(false)} />
      </Modal>
    </>
  );
}
