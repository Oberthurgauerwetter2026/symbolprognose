import { createFileRoute, Link, ClientOnly } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { X } from 'lucide-react';
import { useAdminSession } from '@/components/admin/use-admin-session';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import { AdminThemeToggle } from '@/components/admin/theme-toggle';
import { Button } from '@/components/ui/button';
const AtmospherePanel=lazy(()=>import('@/components/admin/atmosphere-panel'));
export const Route=createFileRoute('/admin_/sounding')({
 staticData:{sitemap:false},ssr:false,
 head:()=>({meta:[{title:'Atmosphärenanalyse · Oberthurgauer Wetter'},{name:'description',content:'Interne Atmosphärenanalyse: Wind auf den Höhenebenen, Wolken und Feuchte, Temperatur und Sounding mit Gewitterkennzahlen.'},{property:'og:title',content:'Atmosphärenanalyse · Oberthurgauer Wetter'},{property:'og:description',content:'Interne Modellprofile für Güttingen und Umgebung.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary'},{name:'robots',content:'noindex, nofollow'}]}),component:Page,
});
function Page(){
 const {password,checking}=useAdminSession(),theme=useAdminTheme();
 return <main className="min-h-svh bg-background text-foreground"><header className="border-b border-border bg-card p-4 sm:p-6"><div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3"><div><p className="text-xs text-muted-foreground">Oberthurgauer Wetter · Redaktion</p><h1 className="mt-1 text-xl font-semibold sm:text-2xl">Atmosphärenanalyse</h1></div><div className="flex gap-1"><AdminThemeToggle theme={theme.theme} toggle={theme.toggle}/><Button asChild variant="ghost" size="icon" aria-label="Zurück zur Redaktion"><Link to="/admin" search={{tab:'werkzeuge'}}><X/></Link></Button></div></div></header><div className="mx-auto max-w-6xl px-3 py-5 sm:px-6">{password?<ClientOnly><Suspense fallback={<p role="status">Atmosphäre wird geladen …</p>}><AtmospherePanel/></Suspense></ClientOnly>:checking?<p role="status">Anmeldung wird geprüft …</p>:<div className="space-y-3"><p>Die Atmosphärenanalyse ist nur für die Redaktion sichtbar.</p><Button asChild variant="outline"><Link to="/admin" search={{tab:'werkzeuge'}}>Zur Anmeldung</Link></Button></div>}</div></main>;
}
