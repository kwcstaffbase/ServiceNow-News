import { useState } from "react";
import { Navigate } from "react-router-dom";
import { AdminLayout } from "../components/admin/AdminLayout.tsx";
import { ItemForm } from "../components/admin/ItemForm.tsx";
import { ItemsList } from "../components/admin/ItemsList.tsx";
import { SettingsDialog } from "../components/admin/SettingsDialog.tsx";
import { useAuth } from "../context/AuthContext.tsx";
import type { Item, ItemCategory, ItemSortOrder, ItemStatus } from "../types/api.ts";

export default function AdminView() {
  const { isEditor } = useAuth();

  const [status, setStatus] = useState<ItemStatus>("active");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ItemSortOrder>("name_asc");
  const [categoryFilter, setCategoryFilter] = useState<ItemCategory[]>([]);
  const [itemCount, setItemCount] = useState(0);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Non-editors are redirected immediately to the user view
  if (!isEditor) return <Navigate to="/" replace />;

  function handleStatusChange(next: ItemStatus) {
    setStatus(next);
    setSearch("");
    setCategoryFilter([]);
    setSort("name_asc");
  }

  return (
    <>
      <AdminLayout
        status={status}
        onStatusChange={handleStatusChange}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onCreateItem={() => setIsCreateOpen(true)}
        search={search}
        onSearchChange={setSearch}
        onSearchClear={() => setSearch("")}
        itemCount={itemCount}
        sort={sort}
        onSortChange={setSort}
        categoryFilter={categoryFilter}
        onCategoryFilterChange={setCategoryFilter}
      >
        <ItemsList
          status={status}
          search={search}
          sort={sort}
          categoryFilter={categoryFilter}
          onCountChange={setItemCount}
          onEdit={setEditingItem}
          onAdd={() => setIsCreateOpen(true)}
        />
      </AdminLayout>

      <ItemForm item={null} isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} />
      <ItemForm
        item={editingItem}
        isOpen={editingItem !== null}
        onClose={() => setEditingItem(null)}
      />

      <SettingsDialog isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} />
    </>
  );
}
