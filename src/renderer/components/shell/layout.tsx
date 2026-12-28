import { SidebarProvider } from "../ui/sidebar";
import { AppSidebar } from "./AppSidebar";
import TitleBar from "./TitleBar";
import { TitleBarSlotProvider } from "./titleBarSlot";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <TitleBarSlotProvider>
        <div className="flex h-screen w-full">
          <AppSidebar />
          <main className="flex flex-col min-h-screen min-w-0 flex-1">
            <TitleBar />
            <div className="flex-1 overflow-auto mt-12 page-transition content-panel">
              {children}
            </div>
          </main>
        </div>
      </TitleBarSlotProvider>
    </SidebarProvider>
  );
}
