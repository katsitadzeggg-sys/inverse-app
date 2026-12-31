/** Photos of one product wanted for teaching the recognition; a start, to be tried (Giorgi, 31.12). */
export const PHOTOS_WANTED = 3;

/** Where a product's own photo is kept: the company's folder, closed to others. */
export const productPhotoPath = (companyId: string, productId: string, id: string) =>
  `${companyId}/products/${productId}/${id}.jpg`;
