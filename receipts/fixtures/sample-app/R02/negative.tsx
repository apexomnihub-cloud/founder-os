import React from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../db';

export function AwaitedOrderButton() {
  const handleOrder = async () => {
    await supabase.from('orders').insert({ id: 1 });
    toast.success('Order placed');
  };

  const handleThen = () => {
    fetch('/api/order').then(() => {
      toast.success('Order placed via then');
    });
  };

  return <button onClick={handleOrder}>Order</button>;
}
