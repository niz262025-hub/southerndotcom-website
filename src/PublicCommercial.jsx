import PropTypes from 'prop-types';
import { useSession, ProductAction } from './session';
import { publicAvailability, publicAvailabilityLabel, PUBLIC_TRIAL_POLICY } from './publicAvailability';

const productShape = PropTypes.shape({slug: PropTypes.string.isRequired, comingSoon: PropTypes.bool});

export function PublicProductAction({product}) {
  const session = useSession();
  return publicAvailability(session, product) === 'active'
    ? <ProductAction product={product} />
    : <span className="coming-soon-label public-commercial-status">{publicAvailabilityLabel(session, product)}</span>;
}
PublicProductAction.propTypes = {product: productShape.isRequired};

export function PublicProductStatus({product}) {
  const session = useSession();
  return <span className="coming-soon-label public-commercial-status">{publicAvailabilityLabel(session, product)}</span>;
}
PublicProductStatus.propTypes = {product: productShape.isRequired};

export function PublicTrialNotice() {
  return <article className="price-card price-card-featured" id="free-trial" aria-labelledby="free-trial-title">
    <h3 id="free-trial-title">Free trial — Coming Soon</h3>
    <p>{PUBLIC_TRIAL_POLICY}</p>
    <div className="founders-actions">
      <a className="btn btn-secondary" href="/register">Create MYOPS account</a>
      <a className="btn btn-secondary" href="/login">Already registered? Login</a>
    </div>
  </article>;
}
