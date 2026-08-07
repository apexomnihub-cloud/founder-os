import React from 'react';

export function AdminPanel({ user }: { user: any }) {
  const isAdmin = user.role === 'admin';
  const canEdit = user.canEdit;

  if (!canEdit) return null;

  return <div>{isAdmin && <button>Edit System</button>}</div>;
}
