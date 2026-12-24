import { create } from 'zustand'

export const useToast = create<{ text: string | null }>(() => ({ text: null }))
let timer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string) {
  clearTimeout(timer)
  useToast.setState({ text })
  timer = setTimeout(() => useToast.setState({ text: null }), 4000)
}
