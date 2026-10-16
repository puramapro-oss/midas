-- A schema-only application restore excludes triggers owned by auth.users even
-- when their target functions live in public or midas. Reassert both profile
-- hooks explicitly so fresh isolated production databases create both rows.

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

DROP TRIGGER IF EXISTS on_auth_user_created_midas ON auth.users;
CREATE TRIGGER on_auth_user_created_midas
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION midas.handle_new_user();
