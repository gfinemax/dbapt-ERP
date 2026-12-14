-- A managed database upgrade can clear custom PostgREST role settings.
-- Keep the ERP's custom schemas available through the Data API.
alter role authenticator
  set pgrst.db_schemas = 'public, graphql_public, finance, approval';

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
