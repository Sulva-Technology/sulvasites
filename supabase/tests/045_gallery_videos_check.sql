do $$
declare b storage.buckets;
begin
  select * into strict b from storage.buckets where id = 'site-assets';
  assert b.file_size_limit = 52428800, 'videos up to 50 MB';
  assert b.allowed_mime_types @> array['image/png','image/jpeg','image/webp','image/gif','image/svg+xml','image/avif','video/mp4','video/webm'], 'pictures and videos';
  assert b.public, 'still public';
end $$;
