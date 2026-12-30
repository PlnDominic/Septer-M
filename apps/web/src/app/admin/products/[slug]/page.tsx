'use client';

import { useParams } from 'next/navigation';
import { useAdmin } from '@/lib/admin/store';
import { BackLink, PageHeader } from '@/components/admin/ui';
import { ProductForm } from '@/components/admin/product-form';

export default function EditProduct() {
  const { slug } = useParams<{ slug: string }>();
  const { products } = useAdmin();
  const product = products.find((p) => p.slug === slug);

  return (
    <>
      <BackLink href="/admin/products">Products</BackLink>
      {product ? (
        <>
          <PageHeader title={product.name} />
          <ProductForm key={product.slug} product={product} />
        </>
      ) : (
        <PageHeader title="Product not found" />
      )}
    </>
  );
}
