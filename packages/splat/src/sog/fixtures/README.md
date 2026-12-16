# Test fixtures for the SOG reader

`webp-lossless.json`: twelve small lossless WebP images, base64, with the SHA-256 of each one's
RGBA texels as libwebp decodes them. The pixels are synthetic (random noise, gradients, palettes of
2, 4, 16 and 200 colours, repeated tiles, correlated channels, codebook-like indices under random
alpha, one pixel, one row, one column), made by a script with numpy and Pillow (libwebp's
encoder, lossless, `exact=True`) to push the encoder into each part of the format: literals and
the colour cache, the predictor and cross-colour transforms, subtract-green, colour indexing with
1-, 2- and 4-bit bundling, long backward references. No scene content: free to use.
