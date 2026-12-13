export function enableEnterToSend() {
  document.querySelectorAll<HTMLTextAreaElement>('.chat-compose textarea').forEach((input) => {
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
      event.preventDefault()
      input.form?.requestSubmit()
    })
  })
}
