import {handlePagesConsult} from '../../pages-gateway.js';

export async function onRequest(context){
 return handlePagesConsult(context);
}
