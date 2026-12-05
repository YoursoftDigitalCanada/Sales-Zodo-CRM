import { useNavigate } from "react-router-dom";

import EstimateModule from "@/components/EstimateModule";
import { Icon, TplPage } from "@/pages/field/TplPage";

// The drawing/measuring tool itself (EstimateModule) is unchanged; only the
// surrounding chrome uses the template page head and card. The tool sits
// outside the zoomed `.pl-tpl` scope so map and polygon pointer maths keep
// working at 1:1.
export default function RoofEstimatorPolygonEditor(): JSX.Element {
  const navigate = useNavigate();

  return (
    <>
    <TplPage
      page="/roof-estimator"
      eyebrow="Estimating"
      title="Roof Polygon Editor"
      sub="Trace the roof facets on the map to measure area and pitch."
      actions={
        <button type="button" className="btn outline" onClick={() => navigate("/roof-estimator")}>
          <Icon name="arrowLeft" size={17} />
          Back to AI Roof Estimator
        </button>
      }
    />
    <div className="fw-tool">
      <EstimateModule />
    </div>
    </>
  );
}
