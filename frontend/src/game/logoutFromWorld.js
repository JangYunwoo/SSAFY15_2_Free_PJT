export async function logoutFromWorld({ save, logout, endSession, openLogin }) {
  await save();
  await logout();
  endSession();
  openLogin();
}
