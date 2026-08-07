export const supabase = {
  from: (table: string) => ({
    insert: (data: any) => Promise.resolve(),
    update: (data: any) => Promise.resolve(),
    select: (query: string) => Promise.resolve()
  })
};
