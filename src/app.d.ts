declare global {
  namespace App {
    interface Locals {
      user: { id: number; username: string; email: string } | null
    }
    interface PageState {}
    interface Platform {
      // Cloudflare Pages/Workers vars and bindings (e.g. the D1 database),
      // exposed by the adapter at request time. The db selector reads the D1
      // binding from here so a D1 deploy resolves without DATABASE_URL.
      env?: Record<string, unknown>
    }
    interface Session {}
  }
}

export {}
