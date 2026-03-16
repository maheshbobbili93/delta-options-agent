import { Router, Route, Switch, Link } from "wouter";
import { useHashLocation } from "wouter/use-hash-location";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Toaster } from "@/components/ui/toaster";
import Dashboard from "@/pages/Dashboard";
import Snapshots from "@/pages/Snapshots";
import SnapshotDetail from "@/pages/SnapshotDetail";
import Settings from "@/pages/Settings";
import NotFound from "@/pages/not-found";
import { LayoutGrid, History, Settings2 } from "lucide-react";

function Sidebar() {
  return (
    <aside className="w-14 bg-card border-r border-border flex flex-col items-center py-4 gap-2 h-full z-10">
      {/* Logo */}
      <div className="w-9 h-9 mb-4" title="Delta Options Agent">
        <svg viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Delta Options Logo">
          <rect width="36" height="36" rx="8" fill="hsl(38 95% 58% / 0.15)"/>
          <path d="M8 28L18 8L28 28H8Z" fill="none" stroke="hsl(38, 95%, 58%)" strokeWidth="2.2" strokeLinejoin="round"/>
          <path d="M11.5 22H24.5" stroke="hsl(38, 95%, 58%)" strokeWidth="1.4" strokeLinecap="round"/>
          <circle cx="18" cy="18" r="2.5" fill="hsl(38, 95%, 58%)"/>
        </svg>
      </div>

      <NavItem href="/" icon={<LayoutGrid size={18}/>} label="Live Chain" />
      <NavItem href="/snapshots" icon={<History size={18}/>} label="Snapshots" />
      <NavItem href="/settings" icon={<Settings2 size={18}/>} label="Settings" />
    </aside>
  );
}

function NavItem({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href}>
      <a
        data-testid={`nav-${label.toLowerCase().replace(/\s/g,"-")}`}
        title={label}
        className="w-9 h-9 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
      >
        {icon}
      </a>
    </Link>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <div className="flex h-screen overflow-hidden bg-background">
        <Sidebar />
        <main className="flex-1 overflow-hidden flex flex-col">
          <Router hook={useHashLocation}>
            <Switch>
              <Route path="/" component={Dashboard} />
              <Route path="/snapshots" component={Snapshots} />
              <Route path="/snapshots/:id" component={SnapshotDetail} />
              <Route path="/settings" component={Settings} />
              <Route component={NotFound} />
            </Switch>
          </Router>
        </main>
      </div>
      <Toaster />
    </QueryClientProvider>
  );
}
