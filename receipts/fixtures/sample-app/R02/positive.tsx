import React from 'react';
import toast from 'react-hot-toast';

export function OrderButton() {
  const handleOrder = () => {
    toast.success('Order placed');
  };

  return <button onClick={handleOrder}>Order</button>;
}
