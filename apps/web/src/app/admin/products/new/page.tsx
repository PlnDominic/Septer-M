'use client';

import { BackLink, PageHeader } from '@/components/admin/ui';
import { ProductForm } from '@/components/admin/product-form';

export default function NewProduct() {
  return (
    <>
      <BackLink href="/admin/products">Products</BackLink>
      <PageHeader title="Add product" />
      <ProductForm />
    </>
  );
}
