import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package,
  Search,
  Plus,
  RefreshCw,
  AlertTriangle,
  Layers,
  Edit,
  Sliders,
  Trash2,
  FolderTree,
  Box,
  Droplets,
  CheckCircle2,
  FlaskConical,
} from 'lucide-react';
import apiClient, { API_BASE_URL } from '../api/client';
import Modal from '../components/common/Modal';
import MetricCard from '../components/common/MetricCard';
import { useAuth } from '../context/AuthContext';
import { fetchActiveGstConfig } from '../utils/gstConfig';

export default function Products() {
  const { hasPermission } = useAuth();
  const navigate = useNavigate();

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('name'); // name | stock_asc | margin_desc

  // Stock Adjustment State
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState('Stock Count Correction');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Edit Product Pricing & Packaging State
  const [editingProduct, setEditingProduct] = useState(null);
  const [editPrice, setEditPrice] = useState('');
  const [editDealerPrice, setEditDealerPrice] = useState('');
  const [editMrp, setEditMrp] = useState('');
  const [editUnitsPerCase, setEditUnitsPerCase] = useState('');
  const [defaultGstRate, setDefaultGstRate] = useState('18');
  const [editGst, setEditGst] = useState('18');
  const [editStatus, setEditStatus] = useState('Active');
  const [editImageFile, setEditImageFile] = useState(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [productSuccess, setProductSuccess] = useState('');

  // Add Product State
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [newProductSku, setNewProductSku] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('Water Bottles');
  const [newProductSize, setNewProductSize] = useState('500 ML');
  const [newProductRetailPrice, setNewProductRetailPrice] = useState('');
  const [newProductDealerPrice, setNewProductDealerPrice] = useState('');
  const [newProductMrp, setNewProductMrp] = useState('');
  const [newProductUnitsPerCase, setNewProductUnitsPerCase] = useState('24');
  const [newProductGst, setNewProductGst] = useState('18');
  const [newProductImageFile, setNewProductImageFile] = useState(null);
  const [isCreatingProduct, setIsCreatingProduct] = useState(false);

  // Category Hierarchy Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('');
  const [editingCat, setEditingCat] = useState(null);

  const fetchAll = useCallback(async () => {
    try {
      setIsLoading(true);
      const [prodRes, catRes, gstCfg] = await Promise.all([
        apiClient.get('/api/products/?all=true'),
        apiClient.get('/api/products/categories/?include_inactive=true').catch(() => ({ data: { categories: [] } })),
        fetchActiveGstConfig(true),
      ]);
      const effGst = String(gstCfg?.effective_gst_rate ?? gstCfg?.default_gst_rate ?? 0);
      setDefaultGstRate(effGst);
      setNewProductGst(effGst);
      setProducts(prodRes.data?.products || prodRes.data?.results || (Array.isArray(prodRes.data) ? prodRes.data : []));
      setCategories(catRes.data?.categories || catRes.data?.results || []);
    } catch (err) {
      console.warn('Products fetch error:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const openEditModal = (p) => {
    setEditingProduct(p);
    setEditPrice(p.price || '');
    setEditDealerPrice(p.dealer_transfer_price || p.wholesale_price || p.price || '');
    setEditMrp(p.mrp || p.price || '');
    setEditUnitsPerCase(p.units_per_case || p.carton_pack_size || 24);
    setEditGst(p.gst ?? defaultGstRate);
    setEditStatus(p.status || 'Active');
    setEditImageFile(null);
    setProductSuccess('');
  };

  const handleSaveProductPricing = async (e) => {
    e.preventDefault();
    if (!editingProduct) return;
    setIsSavingProduct(true);
    setProductSuccess('');
    try {
      await apiClient.patch(`/api/products/${editingProduct.id}/pricing/`, {
        price: parseFloat(editPrice),
        dealer_transfer_price: parseFloat(editDealerPrice),
        mrp: parseFloat(editMrp),
        units_per_case: parseInt(editUnitsPerCase, 10),
        gst: parseInt(editGst, 10),
      });

      if (editStatus !== editingProduct.status || editImageFile) {
        const prodData = new FormData();
        prodData.append('status', editStatus);
        if (editImageFile) prodData.append('image', editImageFile);
        await apiClient.patch(`/api/products/${editingProduct.id}/`, prodData, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
      }

      setProductSuccess('Product pricing & pack configuration updated.');
      fetchAll();
      setTimeout(() => {
        setEditingProduct(null);
        setProductSuccess('');
      }, 800);
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to update product');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    setIsCreatingProduct(true);
    try {
      const formData = new FormData();
      formData.append('name', newProductName.trim());
      formData.append('sku', newProductSku.trim().toUpperCase());
      formData.append('category', newProductCategory);
      formData.append('size', newProductSize);
      formData.append('price', parseFloat(newProductRetailPrice));
      formData.append('dealer_transfer_price', parseFloat(newProductDealerPrice));
      formData.append('mrp', parseFloat(newProductMrp || newProductRetailPrice));
      formData.append('units_per_case', parseInt(newProductUnitsPerCase, 10));
      formData.append('gst', parseInt(newProductGst, 10));
      formData.append('status', 'Active');
      if (newProductImageFile) formData.append('image', newProductImageFile);

      await apiClient.post('/api/products/', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      setIsAddingProduct(false);
      setNewProductName('');
      setNewProductSku('');
      setNewProductRetailPrice('');
      setNewProductDealerPrice('');
      setNewProductMrp('');
      setNewProductImageFile(null);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.response?.data?.error || err.message || 'Failed to create product');
    } finally {
      setIsCreatingProduct(false);
    }
  };

  const handleDeleteProduct = async (p) => {
    if (!window.confirm(`Delete SKU "${p.name}"?`)) return;
    try {
      await apiClient.delete(`/api/products/${p.id}/`);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message || 'Delete failed');
    }
  };

  const handleAdjustInventory = async (e) => {
    e.preventDefault();
    if (!selectedProduct || !adjustQty) return;
    setIsSubmitting(true);
    try {
      await apiClient.post('/api/inventory/stock/adjust/', {
        entity_type: 'PRODUCT',
        entity_id: selectedProduct.id,
        adjusted_quantity: parseInt(adjustQty, 10),
        reason: adjustReason?.trim() || 'Manual Finished Goods Stock Correction',
      });
      setSelectedProduct(null);
      setAdjustQty('');
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.error || err.message || 'Inventory adjustment failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      if (editingCat) {
        await apiClient.patch(`/api/products/categories/${editingCat.id}/`, {
          name: catName.trim(),
          parent: catParentId || null,
        });
      } else {
        await apiClient.post('/api/products/categories/', {
          name: catName.trim(),
          parent: catParentId || null,
          is_active: true,
        });
      }
      setCatName('');
      setCatParentId('');
      setEditingCat(null);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || JSON.stringify(err.response?.data?.errors || '') || err.message);
    }
  };

  const handleDeleteCategory = async (cat) => {
    if (!window.confirm(`Delete category "${cat.name}"?`)) return;
    try {
      await apiClient.delete(`/api/products/categories/${cat.id}/`);
      fetchAll();
    } catch (err) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const resolveProductImg = (prod) => {
    if (prod.image) {
      const img = prod.image;
      if (img.startsWith('http://') || img.startsWith('https://')) return img;
      if (img.includes('200')) return '/products/bhoomi_200ml.png';
      if (img.includes('250')) return '/products/bhoomi_250ml.png';
      if (img.includes('500')) return '/products/bhoomi_500ml.png';
      if (img.includes('1l') || img.includes('1000')) return '/products/bhoomi_1l.png';
      if (img.includes('20l') || img.includes('jar')) return '/products/shv_20l.jpg';
      return `${API_BASE_URL}/${img.replace(/^\//, '')}`;
    }
    const n = (prod.name || '').toLowerCase();
    const s = (prod.sku || '').toLowerCase();
    if (n.includes('200') || s.includes('200')) return '/products/bhoomi_200ml.png';
    if (n.includes('250') || s.includes('250')) return '/products/bhoomi_250ml.png';
    if (n.includes('500') || s.includes('500')) return '/products/bhoomi_500ml.png';
    if (n.includes('1 litre') || n.includes('1l') || s.includes('1l')) return '/products/bhoomi_1l.png';
    if (n.includes('20l') || n.includes('20 litre') || n.includes('jar') || s.includes('20l') || s.includes('jar')) return '/products/shv_20l.jpg';
    return null;
  };

  const filtered = products
    .filter((p) => {
      if (categoryFilter !== 'ALL' && (p.category || '').toLowerCase() !== categoryFilter.toLowerCase()) return false;
      if (!search) return true;
      const q = search.toLowerCase();
      return (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (sortBy === 'stock_asc') {
        return Number(a.stock ?? a.stock_quantity ?? 0) - Number(b.stock ?? b.stock_quantity ?? 0);
      }
      if (sortBy === 'margin_desc') {
        const mA = Number(a.price || 0) - Number(a.dealer_transfer_price || a.price || 0);
        const mB = Number(b.price || 0) - Number(b.dealer_transfer_price || b.price || 0);
        return mB - mA;
      }
      return (a.name || '').localeCompare(b.name || '');
    });

  const activeSkus = products.filter((p) => (p.status || 'Active').toLowerCase() === 'active').length;
  const bottlesCount = products.filter((p) => !(p.name || '').toLowerCase().includes('jar')).length;
  const jarsCount = products.filter((p) => (p.name || '').toLowerCase().includes('jar')).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Products & Master Pricing</h1>
          <p className="text-sm text-slate-500">Packaged water SKUs, categories hierarchy, franchise margins & packaging rules</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => navigate('/moq-delivery')}
            className="inline-flex items-center space-x-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
          >
            <Box className="h-4 w-4" />
            <span>Packaging & MOQ Rules</span>
          </button>
          <button
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center space-x-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <FolderTree className="h-4 w-4" />
            <span>Categories ({categories.length})</span>
          </button>
          <button
            onClick={fetchAll}
            className="inline-flex items-center space-x-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin text-sky-600' : 'text-slate-500'}`} />
            <span>Refresh</span>
          </button>
          {hasPermission('products', 'create') && (
            <button
              onClick={() => setIsAddingProduct(true)}
              className="inline-flex items-center space-x-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-sky-500 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Add Product</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip Matching Flutter Admin */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard title="Total Products" value={String(products.length)} subtitle="Configured SKUs" icon={Package} color="sky" />
        <MetricCard title="Active SKUs" value={String(activeSkus)} subtitle="Live for order intake" icon={CheckCircle2} color="emerald" />
        <MetricCard title="Water Bottles" value={String(bottlesCount)} subtitle="200ml, 250ml, 500ml, 1L" icon={Droplets} color="indigo" />
        <MetricCard title="20L Jars" value={String(jarsCount)} subtitle="Bulk dispensers & refills" icon={Layers} color="amber" />
      </div>

      {/* Search & Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product by name or SKU..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
          />
        </div>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white font-semibold">
          <option value="ALL">All Categories</option>
          {Array.from(new Set(products.map((p) => p.category).filter(Boolean))).map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
        <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white font-semibold">
          <option value="name">Sort: Name (A-Z)</option>
          <option value="stock_asc">Sort: Low Stock First</option>
          <option value="margin_desc">Sort: Highest Margin</option>
        </select>
      </div>

      {/* Products Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-100 text-slate-500 font-semibold uppercase">
              <tr>
                <th className="pb-3">Product & Category</th>
                <th className="pb-3">SKU</th>
                <th className="pb-3">Retail / MRP</th>
                <th className="pb-3">Dealer & Margin</th>
                <th className="pb-3">Pack Size & GST</th>
                <th className="pb-3">Stock</th>
                <th className="pb-3">Status</th>
                <th className="pb-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan="8" className="py-12 text-center text-slate-400">No products found.</td>
                </tr>
              ) : (
                filtered.map((p) => {
                  const stock = p.stock ?? p.current_stock ?? p.stock_quantity ?? 0;
                  const retail = parseFloat(p.price || 0);
                  const dealerPrice = parseFloat(p.dealer_transfer_price ?? p.wholesale_price ?? retail);
                  const marginAmt = Math.max(0, retail - dealerPrice);
                  const marginPct = retail > 0 ? ((marginAmt / retail) * 100).toFixed(1) : '0.0';
                  const packSize = p.units_per_case ?? p.carton_pack_size ?? 24;
                  const isLow = stock <= (p.low_stock_threshold ?? p.reorder_level ?? 10);
                  const isActive = (p.status || 'Active').toLowerCase() === 'active';
                  const productImg = resolveProductImg(p);

                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5">
                        <div className="flex items-center space-x-2.5">
                          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-600 shrink-0 overflow-hidden border border-slate-100 p-0.5">
                            {productImg ? <img src={productImg} alt={p.name} className="h-full w-full object-contain" /> : <Package className="h-4 w-4" />}
                          </div>
                          <div>
                            <div className="font-bold text-slate-900">{p.name}</div>
                            <span className="text-[10px] text-slate-400">{p.category || 'Water'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 font-mono text-slate-500 font-semibold">{p.sku || `SKU-${p.id}`}</td>
                      <td className="py-3.5">
                        <div className="font-bold text-slate-900">₹{retail.toFixed(2)}</div>
                        <div className="text-[10px] text-slate-400">MRP: ₹{parseFloat(p.mrp || retail).toFixed(2)}</div>
                      </td>
                      <td className="py-3.5">
                        <div className="font-bold text-emerald-700">₹{dealerPrice.toFixed(2)}</div>
                        <div className="text-[10px] text-indigo-600 font-semibold">Margin: ₹{marginAmt.toFixed(1)} ({marginPct}%)</div>
                      </td>
                      <td className="py-3.5 text-slate-600">
                        <div>{packSize} units/case</div>
                        <div className="text-[10px] text-slate-400">GST: {p.gst ?? defaultGstRate}%</div>
                      </td>
                      <td className="py-3.5">
                        <span className={`inline-flex items-center space-x-1 font-bold ${isLow ? 'text-rose-600' : 'text-slate-900'}`}>
                          {isLow && <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />}
                          <span>{stock}</span>
                        </span>
                      </td>
                      <td className="py-3.5">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'}`}>
                          {p.status || 'Active'}
                        </span>
                      </td>
                      <td className="py-3.5 text-right whitespace-nowrap space-x-1">
                        <button
                          onClick={() => navigate(`/bom-recipes?productId=${p.id}`)}
                          className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                          title="Manage BOM Formula"
                        >
                          <FlaskConical className="h-3 w-3" />
                          <span>BOM</span>
                        </button>
                        {hasPermission('products', 'edit') && (
                          <button onClick={() => openEditModal(p)} className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer">
                            <Edit className="h-3 w-3" />
                            <span>Pricing</span>
                          </button>
                        )}
                        {hasPermission('inventory', 'edit') && (
                          <button
                            onClick={() => {
                              setSelectedProduct(p);
                              setAdjustQty('');
                              setAdjustReason('Stock Count Correction');
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer"
                          >
                            <Sliders className="h-3 w-3" />
                            <span>Stock</span>
                          </button>
                        )}
                        {hasPermission('products', 'edit') && (
                          <button onClick={() => handleDeleteProduct(p)} className="inline-flex items-center rounded-md bg-rose-50 p-1 text-rose-600 hover:bg-rose-100 cursor-pointer">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CATEGORIES HIERARCHY MODAL */}
      <Modal isOpen={catModalOpen} onClose={() => setCatModalOpen(false)} title="Product Categories Hierarchy" maxWidth="max-w-2xl">
        <div className="space-y-4 text-xs">
          <form onSubmit={handleSaveCategory} className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3">
            <input required placeholder="Category Name" value={catName} onChange={(e) => setCatName(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 bg-white" />
            <select value={catParentId} onChange={(e) => setCatParentId(e.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 bg-white">
              <option value="">Top-Level Category</option>
              {categories.filter((c) => !editingCat || c.id !== editingCat.id).map((c) => (
                <option key={c.id} value={c.id}>Parent: {c.name}</option>
              ))}
            </select>
            <button type="submit" className="rounded-lg bg-sky-600 px-3 py-2 font-bold text-white hover:bg-sky-700 cursor-pointer">
              {editingCat ? 'Update Category' : '+ Add Category'}
            </button>
          </form>

          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl max-h-72 overflow-y-auto">
            {categories.length === 0 ? (
              <p className="py-8 text-center text-slate-400">No categories configured yet.</p>
            ) : (
              categories.map((cat) => (
                <div key={cat.id} className="p-3 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-900">{cat.name}</span>
                    <span className="ml-2 text-[10px] text-slate-400">
                      {cat.parent_name ? `Child of ${cat.parent_name}` : 'Root'} • {cat.product_count ?? 0} SKUs
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => {
                        setEditingCat(null);
                        setCatParentId(String(cat.id));
                        setCatName('');
                      }}
                      className="rounded bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                    >
                      + Child
                    </button>
                    <button
                      onClick={() => {
                        setEditingCat(cat);
                        setCatName(cat.name);
                        setCatParentId(cat.parent ? String(cat.parent) : '');
                      }}
                      className="rounded bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                    >
                      Edit
                    </button>
                    <button onClick={() => handleDeleteCategory(cat)} className="rounded bg-rose-50 p-1 text-rose-600 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </Modal>

      {/* EDIT PRICING & PACK MODAL */}
      {editingProduct && (
        <Modal isOpen={true} onClose={() => setEditingProduct(null)} title={`Edit Pricing & Pack — ${editingProduct.name}`}>
          <form onSubmit={handleSaveProductPricing} className="space-y-3 text-xs">
            {productSuccess && <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 text-emerald-800">{productSuccess}</div>}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Customer Retail Price (₹)</label>
                <input type="number" step="0.01" required value={editPrice} onChange={(e) => setEditPrice(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Dealer Transfer Price (₹)</label>
                <input type="number" step="0.01" required value={editDealerPrice} onChange={(e) => setEditDealerPrice(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Printed MRP (₹)</label>
                <input type="number" step="0.01" required value={editMrp} onChange={(e) => setEditMrp(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Units Per Case / Carton</label>
                <input type="number" required value={editUnitsPerCase} onChange={(e) => setEditUnitsPerCase(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">GST %</label>
                <input type="number" required value={editGst} onChange={(e) => setEditGst(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catalog Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2 bg-white">
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Replace Image (Optional)</label>
              <input type="file" accept="image/*" onChange={(e) => setEditImageFile(e.target.files?.[0] || null)} className="w-full text-[11px]" />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setEditingProduct(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSavingProduct} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
                {isSavingProduct ? 'Saving...' : 'Update Pricing & Pack'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* ADD PRODUCT MODAL */}
      <Modal isOpen={isAddingProduct} onClose={() => setIsAddingProduct(false)} title="Create New Product SKU" maxWidth="max-w-lg">
        <form onSubmit={handleCreateProduct} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Product Name *</label>
              <input required value={newProductName} onChange={(e) => setNewProductName(e.target.value)} placeholder="e.g. SHIVNATH AGENCIES 500ml Water" className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">SKU *</label>
              <input required value={newProductSku} onChange={(e) => setNewProductSku(e.target.value)} placeholder="e.g. SN-500ML" className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Category</label>
              <input value={newProductCategory} onChange={(e) => setNewProductCategory(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Size / Volume</label>
              <input value={newProductSize} onChange={(e) => setNewProductSize(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Retail Price (₹) *</label>
              <input required type="number" step="0.01" value={newProductRetailPrice} onChange={(e) => setNewProductRetailPrice(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Dealer Transfer Price (₹) *</label>
              <input required type="number" step="0.01" value={newProductDealerPrice} onChange={(e) => setNewProductDealerPrice(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">MRP (₹)</label>
              <input type="number" step="0.01" value={newProductMrp} onChange={(e) => setNewProductMrp(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Units / Case</label>
              <input type="number" value={newProductUnitsPerCase} onChange={(e) => setNewProductUnitsPerCase(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">GST %</label>
              <input type="number" value={newProductGst} onChange={(e) => setNewProductGst(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Product Image</label>
              <input type="file" accept="image/*" onChange={(e) => setNewProductImageFile(e.target.files?.[0] || null)} className="w-full text-[11px]" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setIsAddingProduct(false)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
            <button type="submit" disabled={isCreatingProduct} className="rounded-lg bg-sky-600 px-5 py-2 font-bold text-white hover:bg-sky-700 disabled:opacity-50">
              {isCreatingProduct ? 'Creating...' : 'Create Product'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ADJUST STOCK MODAL */}
      {selectedProduct && (
        <Modal isOpen={true} onClose={() => setSelectedProduct(null)} title={`Adjust Inventory — ${selectedProduct.name}`}>
          <form onSubmit={handleAdjustInventory} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Quantity Change (+/-)</label>
              <input type="number" required value={adjustQty} onChange={(e) => setAdjustQty(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Audit Reason</label>
              <textarea rows={2} required value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSelectedProduct(null)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold text-slate-600">Cancel</button>
              <button type="submit" disabled={isSubmitting} className="rounded-lg bg-sky-600 px-4 py-2 font-bold text-white">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
