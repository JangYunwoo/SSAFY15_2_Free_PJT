-- Record real server quotes from this migration onward; never synthesize past prices.
CREATE TABLE property_price_history (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    parcel_id UUID NOT NULL REFERENCES property_parcels(id) ON DELETE CASCADE,
    price BIGINT NOT NULL CHECK (price > 0),
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX ix_property_price_history_parcel ON property_price_history(parcel_id, recorded_at DESC, id DESC);
INSERT INTO property_price_history(parcel_id, price) SELECT id, base_price FROM property_parcels;

CREATE FUNCTION record_property_price() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        INSERT INTO property_price_history(parcel_id, price) VALUES (NEW.id, NEW.base_price);
    ELSIF NEW.base_price IS DISTINCT FROM OLD.base_price THEN
        INSERT INTO property_price_history(parcel_id, price) VALUES (NEW.id, NEW.base_price);
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER property_price_recorded AFTER INSERT OR UPDATE OF base_price ON property_parcels
FOR EACH ROW EXECUTE FUNCTION record_property_price();
