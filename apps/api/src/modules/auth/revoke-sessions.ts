/** Para a atualização aninhada do usuário, na mesma transação do bloqueio ou da senha. */
export function revokeActiveSessions() {
  return { updateMany: { where: { revokedAt: null }, data: { revokedAt: new Date() } } };
}
