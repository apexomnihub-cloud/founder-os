// "use server"
export async function checkAdmin(userRole: string) {
  if (userRole === 'admin') {
    return true;
  }
  return false;
}
