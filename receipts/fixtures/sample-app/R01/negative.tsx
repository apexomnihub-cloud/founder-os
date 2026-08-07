import React, { useState } from 'react';
import { saveOrder } from '../api';

export function SaveButton() {
  const [isHovered, setIsHovered] = useState(false);

  const handleClick = () => {
    saveOrder();
  };

  return (
    <button
      onClick={handleClick}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      Save
    </button>
  );
}
