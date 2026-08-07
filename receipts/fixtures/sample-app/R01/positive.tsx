import React, { useState } from 'react';

export function CheckoutButton() {
  const [count, setCount] = useState(0);

  const handleClick = () => {
    setCount(count + 1);
  };

  return <button onClick={handleClick}>Checkout</button>;
}
