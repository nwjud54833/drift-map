import {checkFail,copy} from '../data';
import {C} from '../theme';
import {out,pos,t} from '../motion';
import CinematicText from '../components/CinematicText';
import PullRequestCard from '../components/PullRequestCard';
import CameraRig from '../components/CameraRig';

export default function PullRequest({f}:{f:number}) {
  // Keep the left edge as the registration point for the incoming review.
  // The focus moves from the comment to the required check, then settles.
  const arrival = out(f,1200,1224);
  const findings = t(f,1240,1266);
  const settle = t(f,1295,1320);
  const focus = findings-settle;
  const reaction = f>=checkFail ? 1-out(f,checkFail,checkFail+12) : 0;
  const zoom = 1+.13*(1-settle)+.075*focus+.006*reaction;
  return <>
    <CameraRig x={-75*(1-arrival)+54*(1-findings)}
      y={42*(1-arrival)+72*(1-findings)-4*focus}
      z={zoom} pan={-4*(1-arrival)} anchor="960px 462px">
      <div style={pos(180,112)}><PullRequestCard f={f}/></div>
    </CameraRig>
    <CinematicText f={f} start={1334} text={copy[5]} size={100} accent="before" color={C.red}
      style={{...pos(0,862),width:1920,textAlign:'center'}}/>
  </>;
}
