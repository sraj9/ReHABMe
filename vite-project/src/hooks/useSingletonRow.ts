import { useCallback, useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'

/**
 * A single-row settings table (id = 1). Fetched from Supabase in live mode;
 * localStorage-backed in demo mode.
 */
export function useSingletonRow<T extends { id: number }>(table: string, storageKey: string, defaults: T) {
  // Demo mode resolves synchronously from localStorage; live mode fetches
  const [row, setRow] = useState<T | null>(() => {
    if (isSupabaseConfigured) return null
    try {
      const raw = localStorage.getItem(storageKey)
      return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<T>) } : defaults
    } catch {
      return defaults
    }
  })
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isSupabaseConfigured) return
    void supabase
      .from(table)
      .select('*')
      .eq('id', 1)
      .single()
      .then(({ data, error: err }) => {
        if (err) setError(err.message)
        setRow((data as T | null) ?? null)
        setLoading(false)
      })
  }, [table])

  const save = useCallback(
    async (patch: Partial<T>): Promise<boolean> => {
      const next = { ...(row ?? defaults), ...patch }
      if (!isSupabaseConfigured) {
        localStorage.setItem(storageKey, JSON.stringify(next))
        setRow(next)
        return true
      }
      const { data, error: err } = await supabase
        .from(table)
        .update(patch as Record<string, unknown>)
        .eq('id', 1)
        .select('*')
        .single()
      if (err) {
        setError(err.message)
        return false
      }
      setRow(data as T)
      return true
    },
    [row, defaults, table, storageKey]
  )

  return { row, loading, error, save }
}
