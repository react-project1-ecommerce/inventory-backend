import Sale from "../models/saleModel.js";

// Customer Reports
export const getCustomerReport = async (req, res) => {
  try {
    const { period, month, quarter, year, startDate, endDate } = req.query;

    if (!["monthly", "quarterly", "yearly", "custom"].includes(period)) {
      return res.status(400).json({
        message: "Invalid reporting period",
      });
    }

    let reportStartDate;
    let reportEndDate;

    if (period === "monthly") {
      if (
        !Number.isInteger(Number(month)) ||
        Number(month) < 1 ||
        Number(month) > 12 ||
        !Number.isInteger(Number(year))
      ) {
        return res.status(400).json({
          message: "Invalid month or year",
        });
      }

      reportStartDate = new Date(Number(year), Number(month) - 1, 1);
      reportEndDate = new Date(Number(year), Number(month), 1);
    } else if (period === "quarterly") {
      if (
        !Number.isInteger(Number(quarter)) ||
        Number(quarter) < 1 ||
        Number(quarter) > 4 ||
        !Number.isInteger(Number(year))
      ) {
        return res.status(400).json({
          message: "Invalid quarter or year",
        });
      }

      const startMonth = (Number(quarter) - 1) * 3;

      reportStartDate = new Date(Number(year), startMonth, 1);
      reportEndDate = new Date(Number(year), startMonth + 3, 1);
    } else if (period === "yearly") {
      if (!Number.isInteger(Number(year))) {
        return res.status(400).json({
          message: "Invalid year",
        });
      }

      reportStartDate = new Date(Number(year), 0, 1);
      reportEndDate = new Date(Number(year) + 1, 0, 1);
    } else if (period === "custom") {
      if (!startDate || !endDate) {
        return res.status(400).json({
          message: "Start date and end date are required",
        });
      }

      reportStartDate = new Date(startDate);
      reportEndDate = new Date(endDate);

      if (
        isNaN(reportStartDate.getTime()) ||
        isNaN(reportEndDate.getTime()) ||
        reportStartDate > reportEndDate
      ) {
        return res.status(400).json({
          message: "Invalid custom date range",
        });
      }

      // Include the complete end date.
      reportEndDate.setDate(reportEndDate.getDate() + 1);
    }

    // Use saleDate for the reporting period.
    const sales = await Sale.find({
      saleDate: {
        $gte: reportStartDate,
        $lt: reportEndDate,
      },
    })
      .populate("customer", "name email phone city country")
      .populate("products.product", "name sku")
      .sort({ saleDate: -1, createdAt: -1 });

    // Build customer purchase totals.
    const customerMap = new Map();

    for (const sale of sales) {
      if (!sale.customer) continue;

      const customerId = sale.customer._id.toString();

      if (!customerMap.has(customerId)) {
        customerMap.set(customerId, {
          customer: sale.customer,
          totalOrders: 0,
          totalPurchaseValue: 0,
        });
      }

      const customerData = customerMap.get(customerId);

      customerData.totalOrders += 1;
      customerData.totalPurchaseValue += sale.totalAmount;
    }

    // Rank customers by total purchase value.
    const topCustomers = Array.from(customerMap.values())
      .sort((a, b) => b.totalPurchaseValue - a.totalPurchaseValue)
      .map((item, index) => ({
        rank: index + 1,
        customer: item.customer,
        totalOrders: item.totalOrders,
        totalPurchaseValue: Number(
          item.totalPurchaseValue.toFixed(2)
        ),
      }));

    // Detailed purchase history.
    const purchaseHistory = sales.map((sale) => ({
      saleId: sale._id,
      saleDate: sale.saleDate || sale.createdAt,
      customer: sale.customer,
      products: sale.products.map((item) => ({
        product: item.product,
        quantity: item.quantity,
        sellingPrice: item.sellingPrice,
        subtotal: item.subtotal,
      })),
      totalAmount: sale.totalAmount,
    }));

    res.status(200).json({
      period,
      totalCustomers: topCustomers.length,
      totalOrders: sales.length,
      totalPurchaseValue: Number(
        sales.reduce((total, sale) => total + sale.totalAmount, 0).toFixed(2)
      ),
      topCustomers,
      purchaseHistory,
    });
  } catch (error) {
    res.status(500).json({
      message: error.message,
    });
  }
};
