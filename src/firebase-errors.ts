function getErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String(error.code)
  }
  return ''
}

export function firebaseErrorMessage(error: unknown): string {
  const code = getErrorCode(error)
  const messages: Record<string, string> = {
    'auth/email-already-in-use': 'Este e-mail já possui uma conta. Tente entrar.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/invalid-email': 'Informe um endereço de e-mail válido.',
    'auth/weak-password': 'A senha precisa ter pelo menos 6 caracteres.',
    'auth/operation-not-allowed': 'Este método de acesso ainda não está ativado no Firebase Authentication.',
    'auth/too-many-requests': 'Muitas tentativas. Aguarde um pouco e tente novamente.',
    'auth/popup-closed-by-user': 'A janela do Google foi fechada antes da conclusão.',
    'auth/unauthorized-domain': 'Este domínio ainda não está autorizado no Firebase Authentication.',
    'permission-denied': 'A operação foi bloqueada pelas regras do Firestore. Verifique se as regras foram publicadas.',
    'not-found': 'O banco do Firestore não foi encontrado. Crie o banco no Firebase Console.',
    'unavailable': 'O Firebase está temporariamente indisponível. Verifique sua conexão e tente novamente.',
  }
  if (messages[code]) return messages[code]
  if (error instanceof Error && error.message) return error.message
  return 'Ocorreu um erro inesperado. Tente novamente.'
}
