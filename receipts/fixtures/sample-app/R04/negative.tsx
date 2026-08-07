import React, { useState } from 'react';

export function Modal() {
  const [isOpen, setIsOpen] = useState(false);
  return <div>{isOpen && <p>Modal Content</p>}</div>;
}
