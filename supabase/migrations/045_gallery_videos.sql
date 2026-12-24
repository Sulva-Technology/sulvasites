-- 045_gallery_videos.sql: run once in the Supabase SQL Editor, after 001-044.
-- Lets owners upload short videos (MP4 or WebM, up to 50 MB) next to their pictures.
-- Who may upload is unchanged. The dashboard keeps pictures at 10 MB.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif','image/svg+xml','image/avif','video/mp4','video/webm']
where id = 'site-assets';
