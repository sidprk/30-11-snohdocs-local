const express = require('express');
const router = express.Router();
const {getFavDocuments, AddToFav} = require('../controllers/favController')
const { authenticateToken } = require('../middlewares/auth');
const { applyIdParamValidation } = require('../middlewares/applyIdParamValidation');

applyIdParamValidation(router);

router.get('/getFavDocuments' , authenticateToken, getFavDocuments)
router.put('/:id/addFavDocuments' , authenticateToken, AddToFav)

module.exports = router;
